"""
Conveyor Stream Orchestrator & Live MJPEG Stream Manager.
Integrates computer vision tracking with the EPA WARM v16 lifecycle engine.
"""

import asyncio
import csv
import io
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from PIL import Image

from ..core.detector import SyntheticConveyorGenerator, WasteDetector
from ..core.tracker import ConveyorTripwireTracker
from ..schemas.metrics import ConveyorTelemetry
from ..schemas.waste_event import WasteDetectionEvent
from ..services.warm_calculator import EpawarmAccountingEngine


class ConveyorStreamManager:
    """Manages continuous conveyor processing, object tracking, and live video feeds."""

    def __init__(
        self, session_id: str = "conveyor-belt-primary", tripwire_y: float = 240.0
    ):
        self.session_id = session_id
        self.tripwire_y = tripwire_y
        self.tracker = ConveyorTripwireTracker(tripwire_y=tripwire_y)
        self.detector = WasteDetector(tripwire_y=tripwire_y)
        self.generator = SyntheticConveyorGenerator(width=640, height=480, speed=8.0)
        self.warm_engine = EpawarmAccountingEngine()

        self.recorded_events: List[WasteDetectionEvent] = []
        self.max_audit_events: int = 5000
        self.start_time: float = time.time()
        self.is_running: bool = True
        self._latest_jpeg: Optional[bytes] = None
        self._latest_raw_image: Optional[Image.Image] = None
        self._last_step_monotonic: float = 0.0
        self._lock = threading.Lock()

    def reset(self):
        """Resets stream metrics and tracker safely across concurrent viewers."""
        with self._lock:
            self.tracker.reset()
            self.recorded_events.clear()
            self.start_time = time.time()
            self._latest_jpeg = None
            self._latest_raw_image = None
            self._last_step_monotonic = 0.0

    def process_next_frame(self, quality: int = 65) -> bytes:
        """
        Advances one frame, performs tracking, updates EPA WARM accounting,
        and renders HUD annotations with optimized JPEG payload compression.
        """
        with self._lock:
            raw_img, detections = self.generator.step()
            self._latest_raw_image = raw_img.copy()

            # Update tracker
            active_tracks, crossing_events = self.tracker.update(detections)

            # Register crossing events into EPA WARM accounting
            if crossing_events:
                self.recorded_events.extend(crossing_events)
                if len(self.recorded_events) > self.max_audit_events:
                    self.recorded_events = self.recorded_events[
                        -self.max_audit_events :
                    ]

            # Compute current avoided GHG for HUD overlay
            elapsed = max(time.time() - self.start_time, 1.0)
            current_telemetry = self.warm_engine.compute_session_telemetry(
                session_id=self.session_id,
                events=self.recorded_events,
                elapsed_seconds=elapsed,
            )

            # Render HUD
            annotated_img = self.detector.draw_hud(
                image=raw_img,
                active_tracks=active_tracks,
                total_co2e=current_telemetry.total_avoided_co2e_kg,
                items_total=current_telemetry.items_total,
            )

            jpeg_bytes = self.detector.encode_jpeg(annotated_img, quality=quality)
            self._latest_jpeg = jpeg_bytes
            self._last_step_monotonic = time.monotonic()
            return jpeg_bytes

    def get_or_advance_frame(self, fps: int = 15, quality: int = 65) -> bytes:
        """
        Returns a shared throttled frame so multiple concurrent MJPEG tabs
        do not accelerate conveyor physics or double-step tracking counters.
        """
        min_interval = 1.0 / max(fps, 1)
        with self._lock:
            now = time.monotonic()
            if self._latest_jpeg is not None and (now - self._last_step_monotonic) < (
                min_interval * 0.85
            ):
                return self._latest_jpeg
        return self.process_next_frame(quality=quality)

    def get_current_telemetry(self) -> ConveyorTelemetry:
        """Retrieves real-time carbon, energy, and purity metrics."""
        with self._lock:
            elapsed = max(time.time() - self.start_time, 1.0)
            events_snapshot = list(self.recorded_events)
        return self.warm_engine.compute_session_telemetry(
            session_id=self.session_id,
            events=events_snapshot,
            elapsed_seconds=elapsed,
        )

    def get_latest_frame(self) -> bytes:
        """Returns the most recent annotated JPEG frame."""
        with self._lock:
            latest = self._latest_jpeg
        if latest is None:
            return self.process_next_frame(quality=75)
        return latest

    def get_latest_raw_image(self) -> Image.Image:
        """Returns the most recent unannotated conveyor PIL image for diagnostic inspection."""
        with self._lock:
            raw = (
                self._latest_raw_image.copy()
                if self._latest_raw_image is not None
                else None
            )
        if raw is None:
            self.process_next_frame(quality=75)
            with self._lock:
                raw = (
                    self._latest_raw_image.copy()
                    if self._latest_raw_image is not None
                    else Image.new("RGB", (640, 480), color=(24, 24, 27))
                )
        return raw

    def get_audit_rows(self) -> List[Dict[str, Any]]:
        """Builds per-event EPA WARM audit rows under lock."""
        with self._lock:
            events_snapshot = list(self.recorded_events)
            session_id = self.session_id

        rows: List[Dict[str, Any]] = []
        for event in events_snapshot:
            summary = self.warm_engine.calculate_single_item(
                event.material, mass_grams=event.estimated_mass_grams
            )
            rows.append(
                {
                    "session_id": session_id,
                    "track_id": event.track_id,
                    "timestamp": event.timestamp.isoformat(),
                    "material": event.material.value,
                    "confidence": round(event.confidence, 4),
                    "is_sorted": event.is_sorted,
                    "mass_grams": summary.mass_grams,
                    "avoided_co2e_kg": summary.avoided_co2e_kg
                    if event.is_sorted
                    else 0.0,
                    "energy_saved_kwh": summary.energy_saved_kwh
                    if event.is_sorted
                    else 0.0,
                }
            )
        return rows

    def export_audit_csv(self) -> str:
        """Serializes tracked tripwire events and EPA WARM impacts into CSV format."""
        rows = self.get_audit_rows()
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "session_id",
                "track_id",
                "timestamp",
                "material",
                "confidence",
                "is_sorted",
                "mass_grams",
                "avoided_co2e_kg",
                "energy_saved_kwh",
            ]
        )
        for row in rows:
            writer.writerow(
                [
                    row["session_id"],
                    row["track_id"],
                    row["timestamp"],
                    row["material"],
                    row["confidence"],
                    row["is_sorted"],
                    row["mass_grams"],
                    row["avoided_co2e_kg"],
                    row["energy_saved_kwh"],
                ]
            )
        return buf.getvalue()

    def export_audit_json(self) -> Dict[str, Any]:
        """Serializes session telemetry summary and per-item audit log into JSON."""
        telemetry = self.get_current_telemetry()
        rows = self.get_audit_rows()
        return {
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "session_id": self.session_id,
            "telemetry": telemetry.model_dump(),
            "event_count": len(rows),
            "events": rows,
        }

    async def generate_mjpeg_stream(self, fps: int = 15, quality: int = 65):
        """Yields continuous multipart MJPEG stream with shared frame-rate pacing."""
        delay = 1.0 / max(fps, 1)
        while self.is_running:
            frame_bytes = self.get_or_advance_frame(fps=fps, quality=quality)
            yield (
                b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + frame_bytes + b"\r\n"
            )
            await asyncio.sleep(delay)
