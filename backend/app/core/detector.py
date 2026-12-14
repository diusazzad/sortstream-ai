"""
Computer Vision Waste Detector and Conveyor Simulation Engine.
Detects industrial recyclable items and renders real-time HUD annotations.
"""

import base64
import io
import math
import random
from collections import deque
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw

from ..schemas.waste_event import MaterialCategory
from .tracker import TrackedItem, calculate_iou

# Standard Color Mapping per Material Class
MATERIAL_PALETTE = {
    MaterialCategory.ALUMINUM_CAN: (56, 189, 248),  # Sky Blue
    MaterialCategory.PET_PLASTIC: (52, 211, 153),  # Emerald
    MaterialCategory.HDPE_PLASTIC: (251, 191, 36),  # Amber
    MaterialCategory.CORRUGATED_CARDBOARD: (251, 146, 60),  # Orange
    MaterialCategory.E_WASTE: (248, 113, 113),  # Red
    MaterialCategory.UNKNOWN: (156, 163, 175),  # Gray
}

CLASSIFIABLE_MATERIALS = [
    MaterialCategory.ALUMINUM_CAN,
    MaterialCategory.PET_PLASTIC,
    MaterialCategory.HDPE_PLASTIC,
    MaterialCategory.CORRUGATED_CARDBOARD,
    MaterialCategory.E_WASTE,
]

DISPOSAL_GUIDANCE = {
    MaterialCategory.ALUMINUM_CAN: "Blue Recycling Bin • Empty & flatten",
    MaterialCategory.PET_PLASTIC: "Blue Recycling Bin • Rinse bottle, cap on",
    MaterialCategory.HDPE_PLASTIC: "Blue Recycling Bin • Rinse jug, keep dry",
    MaterialCategory.CORRUGATED_CARDBOARD: "Paper/OCC Stream • Flatten & keep dry",
    MaterialCategory.E_WASTE: "QUARANTINE • Hazardous drop-off only (Fire risk)",
    MaterialCategory.UNKNOWN: "Manual Inspection Required",
}


class SyntheticConveyorGenerator:
    """Generates synthetic conveyor frames with traversing recyclable waste items."""

    def __init__(self, width: int = 640, height: int = 480, speed: float = 8.0):
        self.width = width
        self.height = height
        self.speed = speed
        self.active_items: List[Dict] = []
        self.frame_count = 0
        self.belt_offset = 0.0

    def spawn_item(self):
        """Randomly spawns a recyclable item at top of the conveyor."""
        categories = [
            (MaterialCategory.ALUMINUM_CAN, 14.2, 50, 80),
            (MaterialCategory.PET_PLASTIC, 23.8, 60, 110),
            (MaterialCategory.HDPE_PLASTIC, 35.0, 75, 120),
            (MaterialCategory.CORRUGATED_CARDBOARD, 65.0, 100, 90),
            (MaterialCategory.E_WASTE, 80.0, 70, 70),
        ]
        cat, mass, w, h = random.choice(categories)
        x = random.uniform(80.0, self.width - 80.0 - w)
        y = -float(h) - random.uniform(10.0, 40.0)

        self.active_items.append(
            {
                "material": cat,
                "mass_grams": mass,
                "w": w,
                "h": h,
                "x": x,
                "y": y,
                "speed": self.speed + random.uniform(-1.0, 1.5),
                "confidence": round(random.uniform(0.88, 0.98), 2),
            }
        )

    def step(self) -> Tuple[Image.Image, List[Dict]]:
        """Advances conveyor simulation by one frame and returns raw frame and ground-truth detections."""
        self.frame_count += 1
        self.belt_offset = (self.belt_offset + self.speed) % 40.0

        # Spawn new items periodically
        if len(self.active_items) < 5 and (
            self.frame_count % 35 == 0 or not self.active_items
        ):
            self.spawn_item()

        # Update item positions
        surviving_items = []
        detections = []
        for item in self.active_items:
            item["y"] += item["speed"]
            x1 = item["x"]
            y1 = item["y"]
            x2 = x1 + item["w"]
            y2 = y1 + item["h"]

            # Keep items on screen or slightly above
            if y1 < self.height + 20:
                surviving_items.append(item)
                # Visible detections
                if y2 > 0 and y1 < self.height:
                    detections.append(
                        {
                            "bbox": [x1, max(0.0, y1), x2, min(float(self.height), y2)],
                            "material": item["material"],
                            "confidence": item["confidence"],
                            "mass_grams": item["mass_grams"],
                        }
                    )

        self.active_items = surviving_items

        # Render base conveyor image
        img = Image.new(
            "RGB", (self.width, self.height), color=(24, 24, 27)
        )  # Dark Slate industrial background
        draw = ImageDraw.Draw(img)

        # Draw conveyor belt surface (textured stripes)
        belt_x1, belt_x2 = 60, self.width - 60
        draw.rectangle([belt_x1, 0, belt_x2, self.height], fill=(39, 39, 42))

        # Belt rollers / slats
        for y_line in range(int(self.belt_offset) - 40, self.height + 40, 40):
            draw.line(
                [(belt_x1, y_line), (belt_x2, y_line)], fill=(55, 55, 60), width=2
            )

        # Draw waste items on the belt
        for item in self.active_items:
            ix1, iy1, ix2, iy2 = (
                item["x"],
                item["y"],
                item["x"] + item["w"],
                item["y"] + item["h"],
            )
            color = MATERIAL_PALETTE.get(item["material"], (150, 150, 150))
            darker_color = tuple(max(0, c - 40) for c in color)
            # Item shadow
            draw.rectangle([ix1 + 4, iy1 + 4, ix2 + 4, iy2 + 4], fill=(15, 15, 18))
            # Item body
            draw.rounded_rectangle(
                [ix1, iy1, ix2, iy2],
                radius=8,
                fill=darker_color,
                outline=color,
                width=2,
            )

        return img, detections


class WasteDetector:
    """Detection pipeline with overlay rendering for live stream feeds & single-frame inspection."""

    def __init__(self, tripwire_y: float = 240.0):
        self.tripwire_y = tripwire_y

    def draw_hud(
        self,
        image: Image.Image,
        active_tracks: List[TrackedItem],
        total_co2e: float = 0.0,
        items_total: int = 0,
    ) -> Image.Image:
        """Overlays bounding boxes, labels, tracking lines, and tripwire HUD on image."""
        hud_img = image.copy()
        draw = ImageDraw.Draw(hud_img)
        w, h = hud_img.size

        # 1. Draw glowing Tripwire Boundary Line (ASCII glyphs for universal Linux font rendering)
        trip_y = int(self.tripwire_y)
        draw.line(
            [(0, trip_y), (w, trip_y)], fill=(16, 185, 129), width=3
        )  # Glowing Green
        draw.text(
            (20, trip_y - 18),
            ">> SORTSTREAM VIRTUAL TRIPWIRE (EPA WARM COUNTING ZONE)",
            fill=(52, 211, 153),
        )

        # 2. Draw Active Tracks & Bounding Boxes
        for track in active_tracks:
            x1, y1, x2, y2 = track.bbox
            color = MATERIAL_PALETTE.get(track.material, (200, 200, 200))

            # Bounding Box
            draw.rectangle([x1, y1, x2, y2], outline=color, width=3)

            # Header Badge
            label = f"ID #{track.track_id} | {track.material.value.upper()} ({int(track.confidence * 100)}%)"
            if track.counted:
                label += " [COUNTED]"
            badge_h = 16
            draw.rectangle(
                [x1, max(0, y1 - badge_h), x1 + len(label) * 7.5, max(badge_h, y1)],
                fill=color,
            )
            draw.text((x1 + 4, max(0, y1 - badge_h) + 2), label, fill=(10, 10, 10))

            # Center tracking dot
            cx, cy = track.centroid
            draw.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=(255, 255, 255))

        # 3. Industrial Telemetry Overlay at top
        banner_h = 32
        draw.rectangle([0, 0, w, banner_h], fill=(10, 10, 12))
        info_text = f"CONVEYOR 01 | ACTIVE: {len(active_tracks)} | COUNTED: {items_total} | AVOIDED GHG: {total_co2e:.4f} kg CO2e"
        draw.text((15, 10), info_text, fill=(228, 228, 231))

        return hud_img

    @staticmethod
    def _classify_region(
        mean_rgb: Tuple[float, float, float], std_rgb: Tuple[float, float, float]
    ) -> Tuple[MaterialCategory, float]:
        """Classifies a segmented waste region using palette distance + spectral/texture heuristics."""
        r, g, b = mean_rgb

        # 1. Check Euclidean match against SortStream palette & inner fill shades
        best_cat = None
        best_dist = float("inf")
        for cat in CLASSIFIABLE_MATERIALS:
            base = MATERIAL_PALETTE[cat]
            darker = tuple(max(0, c - 40) for c in base)
            d_base = math.sqrt(
                (r - base[0]) ** 2 + (g - base[1]) ** 2 + (b - base[2]) ** 2
            )
            d_dark = math.sqrt(
                (r - darker[0]) ** 2 + (g - darker[1]) ** 2 + (b - darker[2]) ** 2
            )
            dist = min(d_base, d_dark)
            if dist < best_dist:
                best_dist = dist
                best_cat = cat

        if best_cat is not None and best_dist <= 85.0:
            confidence = max(0.78, min(0.98, 0.98 - (best_dist / 420.0)))
            return best_cat, round(confidence, 2)

        # 2. Spectral / natural photo heuristics for real uploaded images
        c_max = max(r, g, b)
        c_min = min(r, g, b)
        sat = (c_max - c_min) / c_max if c_max > 1.0 else 0.0
        val = c_max / 255.0
        texture = float(np.mean(std_rgb))

        if r > g + 35.0 and r > b + 35.0 and g < 150.0:
            return MaterialCategory.E_WASTE, 0.84
        if sat < 0.22 and val > 0.55:
            return MaterialCategory.ALUMINUM_CAN, 0.81
        if sat < 0.28 and val < 0.38 and texture > 24.0:
            return MaterialCategory.E_WASTE, 0.77
        if r > g > b and (r - b) > 35.0:
            if g >= 0.65 * r and r > 145.0:
                return MaterialCategory.HDPE_PLASTIC, 0.80
            return MaterialCategory.CORRUGATED_CARDBOARD, 0.82
        if g >= r and g >= b:
            return MaterialCategory.PET_PLASTIC, 0.83
        if b > r:
            return MaterialCategory.ALUMINUM_CAN, 0.80

        return MaterialCategory.PET_PLASTIC, 0.74

    @staticmethod
    def _segment_dense_scene(arr: np.ndarray) -> List[Tuple[int, int, int, int, int]]:
        """
        Splits crowded/cluttered multi-object photos using edge-gradient barriers
        and spectral quantization buckets so touching items do not fuse into one box.
        """
        h, w = arr.shape[:2]
        total_area = float(h * w)

        # 1. Edge magnitude barriers (RGB gradient across neighbors)
        edge_mag = np.zeros((h, w), dtype=np.float32)
        gx = np.linalg.norm(arr[:, 1:, :] - arr[:, :-1, :], axis=2)
        gy = np.linalg.norm(arr[1:, :, :] - arr[:-1, :, :], axis=2)
        edge_mag[:, 1:] = np.maximum(edge_mag[:, 1:], gx)
        edge_mag[1:, :] = np.maximum(edge_mag[1:, :], gy)
        edge_thresh = max(24.0, float(np.percentile(edge_mag, 72)))
        passable = edge_mag < edge_thresh

        # 2. Coarse spectral material buckets so adjacent hues stay separated
        r = arr[:, :, 0]
        g = arr[:, :, 1]
        b = arr[:, :, 2]
        c_max = np.max(arr, axis=2)
        c_min = np.min(arr, axis=2)
        sat = np.where(c_max > 1.0, (c_max - c_min) / np.maximum(c_max, 1.0), 0.0)
        val = c_max / 255.0

        # Bucket IDs:
        # 1 = Red / Dark Hazard, 2 = Cardboard Brown, 3 = Amber HDPE,
        # 4 = Green PET, 5 = Blue/Metallic/Bright White, 0 = Dark Shadow/Background
        buckets = np.zeros((h, w), dtype=np.int32)
        buckets[(sat < 0.24) & (val >= 0.45)] = 5
        buckets[(b > r + 8.0) & (b >= g - 5.0)] = 5
        buckets[(g >= r) & (g >= b) & (val >= 0.20)] = 4
        buckets[(r > 145.0) & (g >= 0.62 * r) & (r > b + 35.0)] = 3
        buckets[(r > g + 8.0) & (g > b) & (r - b > 30.0) & (buckets == 0)] = 2
        buckets[(r > g + 35.0) & (r > b + 35.0) & (g < 150.0)] = 1

        visited = np.zeros((h, w), dtype=bool)
        min_area = max(14, int(total_area * 0.008))
        max_box_area = total_area * 0.32
        candidates: List[Tuple[int, int, int, int, int]] = []

        for sy in range(h):
            for sx in range(w):
                bucket = int(buckets[sy, sx])
                if bucket == 0 or not passable[sy, sx] or visited[sy, sx]:
                    continue
                queue = deque([(sy, sx)])
                visited[sy, sx] = True
                min_x, max_x = sx, sx
                min_y, max_y = sy, sy
                area = 0

                while queue:
                    cy, cx = queue.popleft()
                    area += 1
                    if cx < min_x:
                        min_x = cx
                    if cx > max_x:
                        max_x = cx
                    if cy < min_y:
                        min_y = cy
                    if cy > max_y:
                        max_y = cy

                    for ny, nx in (
                        (cy - 1, cx),
                        (cy + 1, cx),
                        (cy, cx - 1),
                        (cy, cx + 1),
                    ):
                        if (
                            0 <= ny < h
                            and 0 <= nx < w
                            and not visited[ny, nx]
                            and passable[ny, nx]
                            and buckets[ny, nx] == bucket
                        ):
                            visited[ny, nx] = True
                            queue.append((ny, nx))

                bw = max_x - min_x + 1
                bh = max_y - min_y + 1
                box_area = bw * bh
                aspect = max(bw / max(bh, 1), bh / max(bw, 1))
                if (
                    area >= min_area
                    and bw >= 5
                    and bh >= 5
                    and box_area <= max_box_area
                    and aspect <= 5.5
                ):
                    candidates.append((area, min_x, min_y, max_x + 1, max_y + 1))

        # Non-maximum suppression by IoU so overlapping fragments merge cleanly
        candidates.sort(key=lambda item: item[0], reverse=True)
        kept: List[Tuple[int, int, int, int, int]] = []
        for cand in candidates:
            cand_box = [float(cand[1]), float(cand[2]), float(cand[3]), float(cand[4])]
            if any(
                calculate_iou(
                    cand_box,
                    [float(k[1]), float(k[2]), float(k[3]), float(k[4])],
                )
                > 0.45
                for k in kept
            ):
                continue
            kept.append(cand)
            if len(kept) >= 8:
                break

        return kept

    def inspect_image(
        self, image: Image.Image, center_crop: bool = False
    ) -> Tuple[Image.Image, List[Dict]]:
        """
        Runs deterministic PIL + NumPy region segmentation & material classification on a single frame.
        Optionally crops to the central scan zone (`center_crop=True`) for webcam frames so room
        walls/faces outside the reticle are excluded.
        Returns (annotated_image, detections_list).
        """
        rgb_img = image.convert("RGB")
        if center_crop:
            cw, ch = rgb_img.size
            if cw >= 120 and ch >= 120:
                left = int(round(cw * 0.18))
                top = int(round(ch * 0.16))
                right = int(round(cw * 0.82))
                bottom = int(round(ch * 0.84))
                rgb_img = rgb_img.crop((left, top, right, bottom))
        orig_w, orig_h = rgb_img.size

        # Cap working display resolution so base64 previews remain responsive
        max_dim = 960
        if orig_w > max_dim or orig_h > max_dim:
            scale = max_dim / max(orig_w, orig_h)
            disp_w = max(1, int(round(orig_w * scale)))
            disp_h = max(1, int(round(orig_h * scale)))
            rgb_img = rgb_img.resize((disp_w, disp_h), Image.Resampling.BILINEAR)

        w, h = rgb_img.size

        # Downsample for fast O(N) segmentation
        analysis_w = min(160, max(32, w))
        analysis_h = max(24, int(round(h * (analysis_w / max(w, 1)))))
        small_img = rgb_img.resize((analysis_w, analysis_h), Image.Resampling.BILINEAR)
        arr = np.asarray(small_img, dtype=np.float32)

        # Estimate background color & uniformity from outer border strip
        border_pixels = np.concatenate(
            [
                arr[0:2, :, :].reshape(-1, 3),
                arr[-2:, :, :].reshape(-1, 3),
                arr[:, 0:2, :].reshape(-1, 3),
                arr[:, -2:, :].reshape(-1, 3),
            ],
            axis=0,
        )
        bg_rgb = np.median(border_pixels, axis=0)
        border_std = float(np.mean(np.std(border_pixels, axis=0)))

        diff = np.linalg.norm(arr - bg_rgb, axis=2)
        channel_spread = np.max(arr, axis=2) - np.min(arr, axis=2)
        brightness = np.mean(arr, axis=2)

        # Suppress neutral dark belt/slat tones while highlighting chromatic or high-contrast items
        is_neutral_dark_belt = (channel_spread < 16.0) & (brightness < 85.0)
        fg_mask = ((diff > 36.0) & (~is_neutral_dark_belt)) | (channel_spread > 28.0)

        # Suppress thin horizontal HUD lines/slats via 2-row continuity check
        if analysis_h >= 4 and analysis_w >= 4:
            cleaned = fg_mask.copy()
            cleaned[1:-1, :] &= fg_mask[:-2, :] | fg_mask[2:, :]
            cleaned[:, 1:-1] &= fg_mask[:, :-2] | fg_mask[:, 2:]
            fg_mask = cleaned

        # Pass 1: Connected-component BFS for clean/conveyor scenes
        visited = np.zeros((analysis_h, analysis_w), dtype=bool)
        raw_regions: List[Tuple[int, int, int, int, int]] = []
        total_grid_area = float(analysis_w * analysis_h)
        min_area = max(18, int(total_grid_area * 0.008))

        for sy in range(analysis_h):
            for sx in range(analysis_w):
                if not fg_mask[sy, sx] or visited[sy, sx]:
                    continue
                queue = deque([(sy, sx)])
                visited[sy, sx] = True
                min_x, max_x = sx, sx
                min_y, max_y = sy, sy
                area = 0

                while queue:
                    cy, cx = queue.popleft()
                    area += 1
                    if cx < min_x:
                        min_x = cx
                    if cx > max_x:
                        max_x = cx
                    if cy < min_y:
                        min_y = cy
                    if cy > max_y:
                        max_y = cy

                    for ny, nx in (
                        (cy - 1, cx),
                        (cy + 1, cx),
                        (cy, cx - 1),
                        (cy, cx + 1),
                    ):
                        if (
                            0 <= ny < analysis_h
                            and 0 <= nx < analysis_w
                            and fg_mask[ny, nx]
                            and not visited[ny, nx]
                        ):
                            visited[ny, nx] = True
                            queue.append((ny, nx))

                bw = max_x - min_x + 1
                bh = max_y - min_y + 1
                if area < min_area or bw < 4 or bh < 4:
                    continue
                if bw > 0.85 * analysis_w and bh <= max(5, int(0.07 * analysis_h)):
                    continue
                raw_regions.append((area, min_x, min_y, max_x + 1, max_y + 1))

        # Check if Pass 1 merged objects across a cluttered real-world scene
        has_mega_blob = any(
            ((r[3] - r[1]) * (r[4] - r[2])) > 0.42 * total_grid_area
            for r in raw_regions
        )
        if border_std > 40.0 or has_mega_blob:
            dense_regions = self._segment_dense_scene(arr)
            if dense_regions:
                raw_regions = dense_regions

        # Keep top 8 largest foreground regions, sorted top-to-bottom
        raw_regions.sort(key=lambda item: item[0], reverse=True)
        selected = raw_regions[:8]
        selected.sort(key=lambda item: (item[2], item[1]))

        scale_x = w / float(analysis_w)
        scale_y = h / float(analysis_h)
        full_arr = np.asarray(rgb_img, dtype=np.float32)

        detections: List[Dict] = []
        annotated = rgb_img.copy()
        draw = ImageDraw.Draw(annotated)

        for idx, (_, sx1, sy1, sx2, sy2) in enumerate(selected, start=1):
            x1 = max(0, min(w - 1, int(round(sx1 * scale_x))))
            y1 = max(0, min(h - 1, int(round(sy1 * scale_y))))
            x2 = max(x1 + 1, min(w, int(round(sx2 * scale_x))))
            y2 = max(y1 + 1, min(h, int(round(sy2 * scale_y))))

            patch = full_arr[y1:y2, x1:x2]
            if patch.size == 0:
                continue

            # Sample inner core (avoid border shadow bias)
            ph, pw = patch.shape[:2]
            iy1, iy2 = int(ph * 0.15), max(int(ph * 0.15) + 1, int(ph * 0.85))
            ix1, ix2 = int(pw * 0.15), max(int(pw * 0.15) + 1, int(pw * 0.85))
            core = patch[iy1:iy2, ix1:ix2]

            mean_rgb = tuple(float(v) for v in np.mean(core, axis=(0, 1)))
            std_rgb = tuple(float(v) for v in np.std(core, axis=(0, 1)))
            material, confidence = self._classify_region(mean_rgb, std_rgb)

            detections.append(
                {
                    "item_index": idx,
                    "bbox": [float(x1), float(y1), float(x2), float(y2)],
                    "material": material,
                    "confidence": confidence,
                    "is_hazardous": material == MaterialCategory.E_WASTE,
                    "disposal_guidance": DISPOSAL_GUIDANCE.get(
                        material, "Manual Inspection Required"
                    ),
                }
            )

            color = MATERIAL_PALETTE.get(material, (200, 200, 200))
            draw.rectangle([x1, y1, x2, y2], outline=color, width=3)
            badge = f"#{idx} {material.value.upper()} ({int(confidence * 100)}%)"
            if material == MaterialCategory.E_WASTE:
                badge += " [HAZARD]"
            badge_h = 18
            badge_w = min(w - x1, max(90, int(len(badge) * 6.8) + 8))
            top_y = max(0, y1 - badge_h)
            draw.rectangle([x1, top_y, x1 + badge_w, top_y + badge_h], fill=color)
            draw.text((x1 + 4, top_y + 3), badge, fill=(10, 10, 10))

        return annotated, detections

    @staticmethod
    def encode_jpeg(image: Image.Image, quality: int = 80) -> bytes:
        """Encodes PIL Image to JPEG bytes."""
        buf = io.BytesIO()
        image.save(buf, format="JPEG", quality=quality)
        return buf.getvalue()

    @staticmethod
    def encode_jpeg_data_url(image: Image.Image, quality: int = 85) -> str:
        """Encodes PIL Image into a base64 JPEG data URL for UI previews."""
        jpeg_bytes = WasteDetector.encode_jpeg(image, quality=quality)
        encoded = base64.b64encode(jpeg_bytes).decode("ascii")
        return f"data:image/jpeg;base64,{encoded}"
