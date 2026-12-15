import io
import json
from pathlib import Path
from typing import List, Literal, Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

from .config import settings
from .core.detector import WasteDetector
from .schemas.metrics import (
    ConveyorTelemetry,
    FrameInspectionResponse,
    InspectedItemDetail,
)
from .schemas.waste_event import (
    ConveyorItemSummary,
    MaterialCategory,
    WasteDetectionEvent,
)
from .services.stream_manager import ConveyorStreamManager
from .services.warm_calculator import EPA_WARM_V16_FACTORS, EpawarmAccountingEngine

FRONTEND_DIST_DIR = Path(__file__).resolve().parents[2] / "frontend" / "dist"
MAX_INSPECT_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Real-time Conveyor Sorting & EPA WARM v16 Lifecycle Carbon Accounting API",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

warm_engine = EpawarmAccountingEngine()
stream_manager = ConveyorStreamManager()


class QuickEstimateRequest(BaseModel):
    category: MaterialCategory
    mass_grams: Optional[float] = None
    count: int = 1


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": settings.app_name,
        "version": settings.app_version,
        "engine": "EPA WARM v16 & ByteTrack CV",
        "frontend_bundle": (FRONTEND_DIST_DIR / "index.html").is_file(),
    }


# ==========================================
# EPA WARM v16 Carbon & Lifecycle Endpoints
# ==========================================


@app.get("/api/warm/factors")
def get_warm_factors():
    """Returns official EPA WARM v16 lifecycle factors per material."""
    return {
        category.value: {
            "default_unit_mass_grams": profile.default_unit_mass_grams,
            "net_avoided_co2e_per_kg": profile.net_avoided_co2e_per_kg,
            "energy_saved_kwh_per_kg": profile.energy_saved_kwh_per_kg,
            "landfill_density_m3_per_kg": profile.landfill_density_m3_per_kg,
        }
        for category, profile in EPA_WARM_V16_FACTORS.items()
    }


@app.post("/api/warm/calculate-item", response_model=ConveyorItemSummary)
def calculate_item_offset(request: QuickEstimateRequest):
    """Calculates avoided CO2e and energy savings for detected items with zero intermediate rounding error."""
    if request.count <= 0:
        raise HTTPException(status_code=400, detail="Count must be greater than 0")

    profile = warm_engine.get_factor_profile(request.category)
    unit_mass = (
        request.mass_grams
        if (request.mass_grams is not None and request.mass_grams > 0)
        else profile.default_unit_mass_grams
    )
    total_mass_g = unit_mass * request.count
    total_mass_kg = total_mass_g / 1000.0

    total_co2e = round(total_mass_kg * profile.net_avoided_co2e_per_kg, 4)
    total_energy = round(total_mass_kg * profile.energy_saved_kwh_per_kg, 4)

    return ConveyorItemSummary(
        track_id=0,
        material=request.category,
        confidence=1.0,
        mass_grams=round(total_mass_g, 2),
        avoided_co2e_kg=total_co2e,
        energy_saved_kwh=total_energy,
    )


class BatchEventsRequest(BaseModel):
    session_id: str = "demo-conveyor-session"
    elapsed_seconds: float = 60.0
    events: List[WasteDetectionEvent]


@app.post("/api/warm/compute-telemetry", response_model=ConveyorTelemetry)
def compute_telemetry(batch: BatchEventsRequest):
    """Computes comprehensive telemetry for a list of tracked waste detection events."""
    return warm_engine.compute_session_telemetry(
        session_id=batch.session_id,
        events=batch.events,
        elapsed_seconds=batch.elapsed_seconds,
    )


# ==========================================
# Real-Time Conveyor Stream & Vision Feeds
# ==========================================


@app.get("/api/stream/feed")
def get_video_stream():
    """Multipart MJPEG video feed for live React dashboard streaming with bandwidth-optimized payload."""
    return StreamingResponse(
        stream_manager.generate_mjpeg_stream(fps=15, quality=65),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/stream/snapshot")
def get_snapshot():
    """Returns a single annotated JPEG snapshot of the conveyor belt."""
    jpeg_bytes = stream_manager.process_next_frame(quality=80)
    return Response(
        content=jpeg_bytes,
        media_type="image/jpeg",
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/stream/telemetry", response_model=ConveyorTelemetry)
def get_stream_telemetry():
    """Returns real-time aggregated metrics from the active conveyor line."""
    return stream_manager.get_current_telemetry()


@app.get("/api/stream/export")
def export_audit_log(format: Literal["csv", "json"] = "csv"):
    """Exports tracked conveyor events and EPA WARM v16 carbon totals as CSV or JSON."""
    if format == "csv":
        csv_payload = stream_manager.export_audit_csv()
        return Response(
            content=csv_payload,
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": 'attachment; filename="sortstream-audit-log.csv"',
                "Cache-Control": "no-store",
            },
        )

    json_payload = stream_manager.export_audit_json()
    return Response(
        content=json.dumps(json_payload, indent=2),
        media_type="application/json",
        headers={
            "Content-Disposition": 'attachment; filename="sortstream-audit-log.json"',
            "Cache-Control": "no-store",
        },
    )


@app.post("/api/stream/inspect-frame", response_model=FrameInspectionResponse)
async def inspect_frame(
    file: Optional[UploadFile] = File(default=None),
    source: str = Form(default="upload"),
    roi_mode: Literal["full", "center_scan"] = Form(default="full"),
    x_gemini_api_key: Optional[str] = Header(default=None, alias="X-Gemini-Api-Key"),
):
    """
    Inspects an uploaded image, webcam frame, video frame, or the latest live conveyor frame
    using hybrid Gemini Vision (when configured) with deterministic PIL + NumPy fallback,
    and computes EPA WARM v16 carbon & energy impact.
    """
    allowed_upload_sources = {"upload", "webcam", "video_frame"}
    if file is not None:
        raw_bytes = await file.read()
        if not raw_bytes:
            raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
        if len(raw_bytes) > MAX_INSPECT_IMAGE_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Image exceeds 10 MB maximum upload limit.",
            )
        try:
            with Image.open(io.BytesIO(raw_bytes)) as opened:
                img = opened.convert("RGB")
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise HTTPException(
                status_code=400,
                detail="Invalid or unsupported image file. Please upload PNG, JPEG, or WebP.",
            ) from exc
        resolved_source = source if source in allowed_upload_sources else "upload"
    elif source == "live_snapshot":
        img = stream_manager.get_latest_raw_image()
        resolved_source = "live_snapshot"
    else:
        raise HTTPException(
            status_code=400,
            detail="Please provide an image file or specify source='live_snapshot'.",
        )

    annotated_img, raw_detections, engine_mode, engine_label = (
        stream_manager.detector.inspect_image_with_meta(
            img,
            center_crop=(roi_mode == "center_scan"),
            source=resolved_source,
            gemini_api_key=x_gemini_api_key,
            use_ai=True,
        )
    )
    annotated_url = WasteDetector.encode_jpeg_data_url(annotated_img, quality=85)

    item_details: List[InspectedItemDetail] = []
    total_mass_g = 0.0
    total_co2e = 0.0
    total_energy = 0.0
    hazardous_count = 0

    for det in raw_detections:
        summary = warm_engine.calculate_single_item(det["material"])
        is_hazard = bool(det["is_hazardous"])
        if is_hazard:
            hazardous_count += 1
        total_mass_g += summary.mass_grams
        total_co2e += summary.avoided_co2e_kg
        total_energy += summary.energy_saved_kwh
        item_details.append(
            InspectedItemDetail(
                item_index=det["item_index"],
                material=det["material"],
                item_label=det.get("item_label", ""),
                confidence=det["confidence"],
                bounding_box=det["bbox"],
                mass_grams=summary.mass_grams,
                avoided_co2e_kg=summary.avoided_co2e_kg,
                energy_saved_kwh=summary.energy_saved_kwh,
                is_hazardous=is_hazard,
                disposal_guidance=det.get("disposal_guidance", ""),
            )
        )

    disp_w, disp_h = annotated_img.size
    return FrameInspectionResponse(
        source=resolved_source,
        image_width=disp_w,
        image_height=disp_h,
        items_detected=len(item_details),
        hazardous_detected=hazardous_count > 0,
        hazardous_count=hazardous_count,
        total_mass_kg=round(total_mass_g / 1000.0, 4),
        total_avoided_co2e_kg=round(total_co2e, 4),
        total_energy_saved_kwh=round(total_energy, 4),
        engine_mode=engine_mode,
        engine_label=engine_label,
        annotated_image_data_url=annotated_url,
        detections=item_details,
    )


@app.post("/api/stream/reset")
def reset_stream():
    """Resets stream metrics and tracking counters."""
    stream_manager.reset()
    return {"status": "reset", "session_id": stream_manager.session_id}


# ==========================================
# Unified Production Frontend Serving
# ==========================================

if (FRONTEND_DIST_DIR / "assets").is_dir():
    app.mount(
        "/assets",
        StaticFiles(directory=str(FRONTEND_DIST_DIR / "assets")),
        name="frontend-assets",
    )


@app.get("/{full_path:path}")
def serve_frontend_spa(full_path: str):
    """Serves compiled React dashboard & public SEO files in single-service production mode."""
    if full_path.startswith("api/") or full_path == "api":
        raise HTTPException(status_code=404, detail="API route not found")

    if full_path:
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        if candidate.is_file() and FRONTEND_DIST_DIR.resolve() in candidate.parents:
            return FileResponse(str(candidate))

    index_file = FRONTEND_DIST_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))

    raise HTTPException(status_code=404, detail="Frontend build not found")
