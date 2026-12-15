"""
Semantic Multimodal Waste Detection Adapter powered by Google Gemini Interactions API.
Provides structured bounding-box waste classification without loading GPU weights into RAM.
"""

import base64
import io
import logging
from typing import Dict, List, Literal, Optional, Tuple

from PIL import Image
from pydantic import BaseModel, Field

from ..schemas.waste_event import MaterialCategory
from .tracker import calculate_iou

logger = logging.getLogger(__name__)

_MODEL_DISPLAY_NAMES = {
    "gemini-3.1-flash-lite": "Gemini 3.1 Flash-Lite Vision",
    "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite Vision",
    "gemini-4-hydrogen": "Gemini 4 Hydrogen Vision",
}

_WASTE_VISION_PROMPT = (
    "You are an industrial Material Recovery Facility (MRF) optical sorting inspector.\n"
    "Detect up to 8 distinct recyclable, divertable, or hazardous waste items in the image.\n"
    "Map each item strictly into one material class:\n"
    "- aluminum_can: aluminum beverage/food cans or clean crushed metal cans\n"
    "- pet_plastic: clear or tinted PET #1 bottles, clamshells, or food trays\n"
    "- hdpe_plastic: HDPE #2 jugs, milk cartons/jugs, opaque plastic containers, or heavy plastic bags/film\n"
    "- corrugated_cardboard: cardboard boxes, egg cartons, shipping cartons, paperboard\n"
    "- e_waste: batteries, smartphones, cables, chargers, circuit boards, laptops, electronics (HAZARD)\n"
    "- unknown: unclassifiable foil, ceramics, organic debris, or ambiguous trash\n"
    "STRICT EXCLUSIONS: NEVER detect sky, clouds, horizon, buildings, concrete walls, roads, dirt, grass, "
    "trees, furniture, people, hands, or tarps/clothing unless explicitly discarded waste bags/wrappers.\n"
    "If no distinct waste objects are visible, return an empty items list.\n"
    "Return tightly fitted box_2d [ymin, xmin, ymax, xmax] normalized 0 to 1000."
)


class _DetectedWasteBox(BaseModel):
    label: str = Field(
        description="Concise specific waste object name, e.g. 'Crushed Aluminum Can' or 'PET Water Bottle'"
    )
    material: Literal[
        "aluminum_can",
        "pet_plastic",
        "hdpe_plastic",
        "corrugated_cardboard",
        "e_waste",
        "unknown",
    ]
    confidence: float = Field(ge=0.0, le=1.0)
    box_2d: List[int] = Field(
        min_length=4,
        max_length=4,
        description="[ymin, xmin, ymax, xmax] normalized integers from 0 to 1000",
    )


class _WasteVisionResult(BaseModel):
    items: List[_DetectedWasteBox] = Field(default_factory=list)


def _format_model_label(model_name: str) -> str:
    return _MODEL_DISPLAY_NAMES.get(model_name, f"Gemini Vision ({model_name})")


def _normalize_gemini_boxes(
    raw_items: List[_DetectedWasteBox],
    width: int,
    height: int,
    allow_large_foreground: bool = False,
) -> List[Dict]:
    """Converts normalized [ymin, xmin, ymax, xmax] (0-1000) boxes to filtered pixel detections."""
    frame_area = float(max(1, width * height))
    max_area_ratio = 0.78 if allow_large_foreground else 0.48
    candidates: List[Dict] = []

    for item in raw_items:
        if item.confidence < 0.35:
            continue
        ymin, xmin, ymax, xmax = item.box_2d
        # Clamp 0..1000 and reorder if slightly inverted
        y1_n, y2_n = max(0, min(1000, min(ymin, ymax))), max(0, min(1000, max(ymin, ymax)))
        x1_n, x2_n = max(0, min(1000, min(xmin, xmax))), max(0, min(1000, max(xmin, xmax)))

        x1 = float(round((x1_n / 1000.0) * width))
        y1 = float(round((y1_n / 1000.0) * height))
        x2 = float(round((x2_n / 1000.0) * width))
        y2 = float(round((y2_n / 1000.0) * height))

        bw = x2 - x1
        bh = y2 - y1
        if bw < 6.0 or bh < 6.0:
            continue

        area_ratio = (bw * bh) / frame_area
        if area_ratio > max_area_ratio:
            continue

        try:
            material = MaterialCategory(item.material)
        except ValueError:
            material = MaterialCategory.UNKNOWN

        candidates.append(
            {
                "bbox": [x1, y1, x2, y2],
                "material": material,
                "item_label": item.label.strip()[:48],
                "confidence": round(min(0.99, max(0.35, float(item.confidence))), 2),
                "is_hazardous": material == MaterialCategory.E_WASTE,
            }
        )

    # Deduplicate overlapping predictions by confidence via IoU NMS
    candidates.sort(key=lambda d: d["confidence"], reverse=True)
    kept: List[Dict] = []
    for cand in candidates:
        if any(calculate_iou(cand["bbox"], k["bbox"]) > 0.58 for k in kept):
            continue
        kept.append(cand)
        if len(kept) >= 8:
            break

    # Sort top-to-bottom, left-to-right and assign 1-based item_index
    kept.sort(key=lambda d: (d["bbox"][1], d["bbox"][0]))
    for idx, det in enumerate(kept, start=1):
        det["item_index"] = idx

    return kept


def detect_waste_with_gemini(
    image: Image.Image,
    api_key: str,
    primary_model: str = "gemini-3.1-flash-lite",
    fallback_model: str = "gemini-3.5-flash-lite",
    timeout_seconds: float = 20.0,
    allow_large_foreground: bool = False,
) -> Optional[Tuple[List[Dict], str]]:
    """
    Runs semantic object detection on a single PIL image using the Google Gemini Interactions API.
    Returns (detections_list, engine_label) on API success, or None if SDK unavailable / request failed.
    """
    if not api_key or not api_key.strip():
        return None

    try:
        from google import genai
    except ImportError:
        logger.warning("google-genai package missing; skipping Gemini vision pass.")
        return None

    # Resize to balanced inspection dimension for fast low-latency uploads
    upload_img = image.convert("RGB").copy()
    upload_img.thumbnail((800, 800), Image.Resampling.BILINEAR)
    buf = io.BytesIO()
    upload_img.save(buf, format="JPEG", quality=82)
    b64_payload = base64.b64encode(buf.getvalue()).decode("utf-8")

    disp_w, disp_h = image.size
    models_to_try: List[str] = []
    for candidate in (primary_model, fallback_model):
        clean = (candidate or "").strip()
        if clean and clean not in models_to_try:
            models_to_try.append(clean)

    client = genai.Client(
        api_key=api_key.strip(),
        http_options={"timeout": int(max(5.0, timeout_seconds) * 1000)},
    )

    for model_name in models_to_try:
        try:
            interaction = client.interactions.create(
                model=model_name,
                input=[
                    {"type": "text", "text": _WASTE_VISION_PROMPT},
                    {"type": "image", "data": b64_payload, "mime_type": "image/jpeg"},
                ],
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": _WasteVisionResult.model_json_schema(),
                },
                store=False,
            )
            output_text = getattr(interaction, "output_text", None) or ""
            if not output_text:
                continue
            parsed = _WasteVisionResult.model_validate_json(output_text)
            detections = _normalize_gemini_boxes(
                parsed.items,
                width=disp_w,
                height=disp_h,
                allow_large_foreground=allow_large_foreground,
            )
            return detections, _format_model_label(model_name)
        except Exception as exc:
            # Never log credentials or request headers
            logger.warning(
                "Gemini vision pass failed on model=%s (%s); trying next/fallback.",
                model_name,
                type(exc).__name__,
            )

    return None
