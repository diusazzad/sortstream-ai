import csv
import io

from app.main import FRONTEND_DIST_DIR, app, stream_manager
from app.schemas.waste_event import MaterialCategory, WasteDetectionEvent
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert "EPA WARM" in data["engine"]
    assert "frontend_bundle" in data


def test_get_warm_factors():
    response = client.get("/api/warm/factors")
    assert response.status_code == 200
    factors = response.json()
    assert MaterialCategory.ALUMINUM_CAN.value in factors
    assert (
        factors[MaterialCategory.ALUMINUM_CAN.value]["net_avoided_co2e_per_kg"] == 9.15
    )
    assert (
        factors[MaterialCategory.HDPE_PLASTIC.value]["net_avoided_co2e_per_kg"] == 0.96
    )
    assert factors[MaterialCategory.E_WASTE.value]["net_avoided_co2e_per_kg"] == 1.9


def test_calculate_item_endpoint():
    payload = {"category": MaterialCategory.ALUMINUM_CAN.value, "count": 5}
    response = client.post("/api/warm/calculate-item", json=payload)
    assert response.status_code == 200
    data = response.json()
    # 5 cans = 5 * 14.2g = 71g = 0.071 kg
    assert data["mass_grams"] == 71.0
    expected_co2e = round(0.071 * 9.15, 4)
    assert data["avoided_co2e_kg"] == expected_co2e


def test_calculate_item_supports_all_dashboard_categories():
    for cat in (
        MaterialCategory.ALUMINUM_CAN,
        MaterialCategory.PET_PLASTIC,
        MaterialCategory.HDPE_PLASTIC,
        MaterialCategory.CORRUGATED_CARDBOARD,
        MaterialCategory.E_WASTE,
    ):
        response = client.post(
            "/api/warm/calculate-item", json={"category": cat.value, "count": 2}
        )
        assert response.status_code == 200
        assert response.json()["material"] == cat.value


def test_calculate_item_zero_count_raises_400():
    payload = {"category": MaterialCategory.PET_PLASTIC.value, "count": 0}
    response = client.post("/api/warm/calculate-item", json=payload)
    assert response.status_code == 400


def test_export_audit_log_csv_and_json():
    stream_manager.reset()
    with stream_manager._lock:
        stream_manager.recorded_events.append(
            WasteDetectionEvent(
                track_id=101,
                material=MaterialCategory.ALUMINUM_CAN,
                confidence=0.96,
                bounding_box=[100.0, 220.0, 150.0, 300.0],
                estimated_mass_grams=14.2,
                is_sorted=True,
            )
        )
        stream_manager.recorded_events.append(
            WasteDetectionEvent(
                track_id=102,
                material=MaterialCategory.E_WASTE,
                confidence=0.92,
                bounding_box=[220.0, 220.0, 290.0, 290.0],
                estimated_mass_grams=80.0,
                is_sorted=True,
            )
        )

    csv_resp = client.get("/api/stream/export?format=csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "sortstream-audit-log.csv" in csv_resp.headers["content-disposition"]

    rows = list(csv.DictReader(io.StringIO(csv_resp.text)))
    assert len(rows) == 2
    assert rows[0]["track_id"] == "101"
    assert rows[0]["material"] == "aluminum_can"
    assert rows[1]["material"] == "e_waste"

    json_resp = client.get("/api/stream/export?format=json")
    assert json_resp.status_code == 200
    assert "application/json" in json_resp.headers["content-type"]
    assert "sortstream-audit-log.json" in json_resp.headers["content-disposition"]
    payload = json_resp.json()
    assert payload["event_count"] == 2
    assert payload["telemetry"]["items_total"] == 2
    assert payload["telemetry"]["breakdown_by_material"]["e_waste"]["count"] == 1

    bad_resp = client.get("/api/stream/export?format=xml")
    assert bad_resp.status_code == 422

    stream_manager.reset()


def test_inspect_frame_upload_and_error_handling():
    img = Image.new("RGB", (640, 480), color=(39, 39, 42))
    draw = ImageDraw.Draw(img)
    # Aluminum can region (Sky Blue)
    draw.rectangle([100, 100, 180, 220], fill=(56, 189, 248))
    # E-waste region (Red)
    draw.rectangle([340, 140, 440, 250], fill=(248, 113, 113))

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    buf.seek(0)

    resp = client.post(
        "/api/stream/inspect-frame",
        files={"file": ("conveyor_sample.jpg", buf, "image/jpeg")},
        data={"source": "upload"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["source"] == "upload"
    assert data["items_detected"] == 2
    assert data["hazardous_detected"] is True
    assert data["hazardous_count"] == 1
    assert data["total_avoided_co2e_kg"] > 0
    assert data["annotated_image_data_url"].startswith("data:image/jpeg;base64,")
    detected_materials = {d["material"] for d in data["detections"]}
    assert detected_materials == {"aluminum_can", "e_waste"}
    assert all(d.get("disposal_guidance") for d in data["detections"])

    # Webcam center_scan ROI mode & video_frame mode
    buf.seek(0)
    webcam_resp = client.post(
        "/api/stream/inspect-frame",
        files={"file": ("webcam.jpg", buf, "image/jpeg")},
        data={"source": "webcam", "roi_mode": "center_scan"},
    )
    assert webcam_resp.status_code == 200
    assert webcam_resp.json()["source"] == "webcam"

    buf.seek(0)
    vid_resp = client.post(
        "/api/stream/inspect-frame",
        files={"file": ("clip_frame.jpg", buf, "image/jpeg")},
        data={"source": "video_frame", "roi_mode": "full"},
    )
    assert vid_resp.status_code == 200
    assert vid_resp.json()["source"] == "video_frame"

    # Live snapshot mode
    live_resp = client.post(
        "/api/stream/inspect-frame",
        data={"source": "live_snapshot"},
    )
    assert live_resp.status_code == 200
    assert live_resp.json()["source"] == "live_snapshot"

    # Corrupt payload rejected with HTTP 400
    bad_file_resp = client.post(
        "/api/stream/inspect-frame",
        files={"file": ("broken.txt", io.BytesIO(b"not-an-image"), "text/plain")},
    )
    assert bad_file_resp.status_code == 400

    # Missing both file and live_snapshot rejected with HTTP 400
    empty_resp = client.post("/api/stream/inspect-frame", data={"source": "upload"})
    assert empty_resp.status_code == 400


def test_unknown_api_route_returns_404():
    response = client.get("/api/nonexistent-endpoint")
    assert response.status_code == 404


def test_root_serves_frontend_when_dist_exists():
    response = client.get("/")
    if (FRONTEND_DIST_DIR / "index.html").is_file():
        assert response.status_code == 200
        assert "text/html" in response.headers["content-type"]
    else:
        assert response.status_code == 404


def test_inspect_frame_gemini_vision_mock_and_graceful_fallback(monkeypatch):
    """Verify Gemini Vision path honors custom header & degrades cleanly on API failure without leaking secrets."""
    import app.core.detector as detector_mod

    # Non-palette dense textured photo so Synthetic Palette Fast-Path does not intercept
    img = Image.new("RGB", (640, 480), color=(190, 195, 198))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 240, 640, 480], fill=(102, 96, 88))
    draw.rectangle([240, 280, 360, 390], fill=(168, 122, 82))

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)

    def _fake_gemini_success(**kwargs):
        assert kwargs["api_key"] == "dummy-test-key-never-logged"
        return (
            [
                {
                    "item_index": 1,
                    "bbox": [240.0, 280.0, 360.0, 390.0],
                    "material": MaterialCategory.CORRUGATED_CARDBOARD,
                    "item_label": "Egg Carton",
                    "confidence": 0.91,
                    "is_hazardous": False,
                }
            ],
            "Gemini 3.1 Flash-Lite Vision",
        )

    monkeypatch.setattr(detector_mod, "detect_waste_with_gemini", _fake_gemini_success)
    buf.seek(0)
    resp = client.post(
        "/api/stream/inspect-frame",
        files={"file": ("dump.jpg", buf, "image/jpeg")},
        data={"source": "video_frame", "roi_mode": "full"},
        headers={"X-Gemini-Api-Key": "dummy-test-key-never-logged"},
    )
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["engine_mode"] == "gemini_vision"
    assert payload["engine_label"] == "Gemini 3.1 Flash-Lite Vision"
    assert payload["items_detected"] == 1
    assert payload["detections"][0]["material"] == "corrugated_cardboard"
    assert payload["detections"][0]["item_label"] == "Egg Carton"
    assert payload["total_avoided_co2e_kg"] > 0
    assert "dummy-test-key-never-logged" not in resp.text

    # Simulate Gemini outage/quota exhaustion -> graceful 200 fallback
    monkeypatch.setattr(detector_mod, "detect_waste_with_gemini", lambda **kwargs: None)
    buf.seek(0)
    fb_resp = client.post(
        "/api/stream/inspect-frame",
        files={"file": ("dump.jpg", buf, "image/jpeg")},
        data={"source": "video_frame", "roi_mode": "full"},
        headers={"X-Gemini-Api-Key": "dummy-test-key-never-logged"},
    )
    assert fb_resp.status_code == 200
    fb_data = fb_resp.json()
    assert fb_data["engine_mode"] == "heuristic_fallback"
    assert fb_data["engine_label"] == "Offline Zero-GPU Heuristic"
