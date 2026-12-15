import pytest
from app.core.detector import (
    MATERIAL_PALETTE,
    SyntheticConveyorGenerator,
    WasteDetector,
)
from app.core.tracker import ConveyorTripwireTracker, calculate_iou
from app.main import app
from app.schemas.waste_event import MaterialCategory
from app.services.stream_manager import ConveyorStreamManager
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

client = TestClient(app)


def test_iou_calculation():
    # Exact overlap
    box = [10.0, 10.0, 50.0, 50.0]
    assert calculate_iou(box, box) == 1.0

    # No overlap
    boxA = [0.0, 0.0, 10.0, 10.0]
    boxB = [20.0, 20.0, 30.0, 30.0]
    assert calculate_iou(boxA, boxB) == 0.0

    # Partial overlap
    box1 = [0.0, 0.0, 20.0, 20.0]  # area 400
    box2 = [10.0, 0.0, 30.0, 20.0]  # area 400, intersection [10, 0, 20, 20] area 200
    # union = 400 + 400 - 200 = 600, IoU = 200 / 600 = 1/3
    assert abs(calculate_iou(box1, box2) - (1.0 / 3.0)) < 1e-4


def test_tripwire_exact_single_count_guarantee():
    """Verify that an object crossing the tripwire boundary triggers exactly once."""
    tracker = ConveyorTripwireTracker(
        tripwire_y=200.0, tripwire_direction="top_to_bottom"
    )

    # Frame 1: Object above tripwire line (y: 100 to 180, cy = 140)
    det_f1 = [
        {
            "bbox": [50.0, 100.0, 90.0, 180.0],
            "material": MaterialCategory.ALUMINUM_CAN,
            "confidence": 0.95,
            "mass_grams": 14.2,
        }
    ]
    tracks_f1, events_f1 = tracker.update(det_f1)
    assert len(tracks_f1) == 1
    assert len(events_f1) == 0  # not yet crossed
    track_id = tracks_f1[0].track_id

    # Frame 2: Object moves across tripwire line (y: 180 to 260, cy = 220)
    det_f2 = [
        {
            "bbox": [52.0, 180.0, 92.0, 260.0],
            "material": MaterialCategory.ALUMINUM_CAN,
            "confidence": 0.96,
            "mass_grams": 14.2,
        }
    ]
    tracks_f2, events_f2 = tracker.update(det_f2)
    assert len(tracks_f2) == 1
    assert tracks_f2[0].track_id == track_id
    assert len(events_f2) == 1  # Triggered!
    assert events_f2[0].track_id == track_id
    assert events_f2[0].material == MaterialCategory.ALUMINUM_CAN

    # Frame 3: Object continues past tripwire line (y: 250 to 330, cy = 290)
    det_f3 = [
        {
            "bbox": [53.0, 250.0, 93.0, 330.0],
            "material": MaterialCategory.ALUMINUM_CAN,
            "confidence": 0.94,
            "mass_grams": 14.2,
        }
    ]
    tracks_f3, events_f3 = tracker.update(det_f3)
    assert len(tracks_f3) == 1
    assert tracks_f3[0].track_id == track_id
    # Crucial guarantee: Zero double-counting!
    assert len(events_f3) == 0
    assert tracks_f3[0].counted is True


def test_synthetic_conveyor_generator():
    """Verify synthetic conveyor produces valid image and detections."""
    gen = SyntheticConveyorGenerator(width=640, height=480, speed=10.0)
    # Run multiple steps
    for _ in range(5):
        img, dets = gen.step()
    assert img.size == (640, 480)
    assert isinstance(dets, list)


def test_detector_inspect_image_segments_palette_classes():
    """Verify WasteDetector.inspect_image segments and classifies distinct material blocks."""
    detector = WasteDetector()
    img = Image.new("RGB", (640, 480), color=(39, 39, 42))
    draw = ImageDraw.Draw(img)
    draw.rectangle(
        [90, 90, 160, 190], fill=MATERIAL_PALETTE[MaterialCategory.PET_PLASTIC]
    )
    draw.rectangle(
        [260, 120, 360, 210],
        fill=MATERIAL_PALETTE[MaterialCategory.CORRUGATED_CARDBOARD],
    )
    draw.rectangle(
        [430, 240, 510, 320], fill=MATERIAL_PALETTE[MaterialCategory.E_WASTE]
    )

    annotated, detections = detector.inspect_image(img)
    assert annotated.size == (640, 480)
    assert len(detections) == 3
    materials = [d["material"] for d in detections]
    assert MaterialCategory.PET_PLASTIC in materials
    assert MaterialCategory.CORRUGATED_CARDBOARD in materials
    assert MaterialCategory.E_WASTE in materials
    assert any(d["is_hazardous"] for d in detections)


def test_detector_inspect_image_splits_crowded_edge_to_edge_scene():
    """Verify dense cluttered waste frames split into multiple objects instead of one full-frame box."""
    detector = WasteDetector()
    img = Image.new("RGB", (640, 480), color=(225, 225, 225))
    draw = ImageDraw.Draw(img)
    # Touching items filling borders and interior
    draw.rectangle([0, 0, 210, 240], fill=(38, 130, 82))  # Green PET cup
    draw.rectangle([210, 0, 430, 230], fill=(158, 108, 64))  # Brown cardboard bag
    draw.rectangle([430, 0, 640, 240], fill=(215, 52, 48))  # Red cup / hazard
    draw.rectangle([0, 240, 310, 480], fill=(235, 192, 58))  # Yellow HDPE jug
    draw.rectangle([310, 230, 640, 480], fill=(92, 168, 224))  # Blue/Silver can

    annotated, detections = detector.inspect_image(img)
    assert annotated.size == (640, 480)
    assert len(detections) >= 3
    # Ensure no single bounding box swallows almost the entire frame
    for det in detections:
        x1, y1, x2, y2 = det["bbox"]
        box_area_ratio = ((x2 - x1) * (y2 - y1)) / (640.0 * 480.0)
        assert box_area_ratio <= 0.35


def test_shared_stream_frame_pacing_prevents_multi_viewer_speedup():
    """Multiple concurrent viewers within one frame interval share the same frame."""
    mgr = ConveyorStreamManager(session_id="pacing-test")
    first = mgr.get_or_advance_frame(fps=1, quality=65)
    frame_count_after_first = mgr.generator.frame_count
    second = mgr.get_or_advance_frame(fps=1, quality=65)

    assert second == first
    assert mgr.generator.frame_count == frame_count_after_first == 1


def test_stream_endpoints():
    """Verify live snapshot, telemetry, and reset endpoints."""
    # Snapshot
    snap_resp = client.get("/api/stream/snapshot")
    assert snap_resp.status_code == 200
    assert snap_resp.headers["content-type"] == "image/jpeg"
    assert len(snap_resp.content) > 1000

    # Telemetry
    telem_resp = client.get("/api/stream/telemetry")
    assert telem_resp.status_code == 200
    telem_data = telem_resp.json()
    assert "items_total" in telem_data
    assert "total_avoided_co2e_kg" in telem_data

    # Reset
    reset_resp = client.post("/api/stream/reset")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["status"] == "reset"


def test_heuristic_fallback_rejects_overcast_sky_and_neutral_concrete():
    """Verify hardened offline heuristic does not misclassify overcast sky or grey wall as aluminum/PET."""
    detector = WasteDetector()
    img = Image.new("RGB", (640, 480), color=(222, 226, 225))  # Bright overcast sky
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 120, 220, 320], fill=(84, 86, 79))  # Neutral grey-green concrete wall
    draw.rectangle([20, 320, 220, 470], fill=(29, 37, 49))  # Dark navy cloth/tarp

    _, detections, mode, _ = detector.inspect_image_with_meta(
        img, source="video_frame", use_ai=False
    )
    assert mode == "heuristic_fallback"
    materials = [d["material"] for d in detections]
    assert MaterialCategory.ALUMINUM_CAN not in materials
    assert MaterialCategory.PET_PLASTIC not in materials
    assert MaterialCategory.E_WASTE not in materials


def test_heuristic_fallback_rejects_textured_human_skin_tones():
    """Verify textured warm facial/hand skin tones do not trigger false e-waste or cardboard boxes."""
    import numpy as np

    rng = np.random.default_rng(42)
    base = np.full((240, 320, 3), [148.0, 102.0, 76.0], dtype=np.float32)
    noise = rng.normal(0.0, 14.0, size=(240, 320, 3))
    skin_arr = np.clip(base + noise, 0, 255).astype(np.uint8)
    img = Image.new("RGB", (640, 480), color=(215, 215, 215))
    img.paste(Image.fromarray(skin_arr), (160, 120))

    detector = WasteDetector()
    _, detections, mode, _ = detector.inspect_image_with_meta(
        img, source="webcam", use_ai=False
    )
    assert mode == "heuristic_fallback"
    materials = [d["material"] for d in detections]
    assert MaterialCategory.E_WASTE not in materials
    assert MaterialCategory.CORRUGATED_CARDBOARD not in materials


def test_gemini_normalizer_filters_non_waste_labels_and_keeps_polythene():
    """Verify Gemini box sanitizer strips face/cloth/curtain labels and keeps polythene waste."""
    from app.core.gemini_vision import _DetectedWasteBox, _normalize_gemini_boxes

    raw = [
        _DetectedWasteBox(
            label="Discarded blue cloth",
            material="unknown",
            confidence=0.88,
            box_2d=[500, 100, 800, 300],
        ),
        _DetectedWasteBox(
            label="Human Face",
            material="e_waste",
            confidence=0.91,
            box_2d=[100, 200, 600, 500],
        ),
        _DetectedWasteBox(
            label="Polythene Carry Bag",
            material="hdpe_plastic",
            confidence=0.82,
            box_2d=[420, 450, 650, 620],
        ),
    ]
    kept = _normalize_gemini_boxes(raw, width=640, height=480)
    assert len(kept) == 1
    assert kept[0]["material"] == MaterialCategory.HDPE_PLASTIC
    assert kept[0]["item_label"] == "Polythene Carry Bag"
