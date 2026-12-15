<div align="center">

# 🌿 SortStream AI

### Real-Time Conveyor Waste Tracking & EPA WARM v16 Carbon Accounting Platform

**Arbiter Hacks V1 — Devpost Hackathon Project**  
_Track: Theme Track — "Rethinking Waste"_  
**Live Demo:** [https://sortstream-ai.onrender.com/](https://sortstream-ai.onrender.com/) &nbsp;|&nbsp; **Video Demo (82s):** [https://youtu.be/yAsrZc-iJMo](https://youtu.be/yAsrZc-iJMo)

[![Watch SortStream AI Demo](frontend/public/og-card.jpg)](https://youtu.be/yAsrZc-iJMo)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688.svg)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-18-61DAFB.svg)](https://react.dev/)
[![Tracking: IoU + Centroid](https://img.shields.io/badge/Tracking-ByteTrack--Style_Tripwire-indigo.svg)](backend/app/core/tracker.py)

</div>

---

## 📌 Problem Statement & Case Study

In consumer recycling apps, users take a photo of one item on a clean table. **Inside real Material Recovery Facilities (MRFs) and municipal sorting lines, that fails immediately:**

1. **Double-Counting Errors:** A camera capturing 15–30 FPS sees the same bottle across 15+ consecutive frames; naive frame classifiers count it repeatedly and corrupt carbon/tonnage audits.
2. **Hazardous E-Waste Ignition Risk:** Lithium batteries and small electronics entering balers/compactors cause thermal runaway fires—operators need instant visual and audible interception alerts.
3. **Lack of Auditable Carbon Metrics:** Raw item counts don't satisfy ESG or municipal reporting—facilities need verified $\text{CO}_2\text{e}$, embodied energy ($\text{kWh}$ / BTU), landfill volume ($\text{m}^3$), and exportable CSV/JSON audit logs.

**SortStream AI** combines persistent multi-object tripwire tracking with a deterministic **U.S. EPA WARM v16 (Waste Reduction Model)** lifecycle accounting engine, packaged as a zero-GPU cloud-deployable operations console.

---

## 🚀 Implemented Features

1. **Zero Double-Counting Tripwire Tracker (`ConveyorTripwireTracker`):**
   - Two-stage **IoU + Centroid Distance** multi-object association ([`backend/app/core/tracker.py`](backend/app/core/tracker.py)) with persistent `track_id`s.
   - Virtual tripwire counting boundary (`Y=240px`) ensures each item triggers exactly **one** `WasteDetectionEvent` upon crossing.
   - Thread-safe shared frame pacing (`get_or_advance_frame`) ensures concurrent browser viewers observe the same 15 FPS conveyor state without accelerating belt speed.

2. **EPA WARM v16 Lifecycle Carbon & Energy Engine:**
   - Computes real-time avoided emissions using EPA WARM v16 lifecycle differentials:
     - `ΔE_net = Σ M_m × (EF_landfill,m − EF_recycle,m)`
   - Tracks `kg CO₂e`, Metric Tons `CO₂e`, `kWh`, `Million BTUs`, sorting purity `%`, and landfill volume diverted (`m³`), plus an **Interactive EPA WARM Calculator** modal with custom mass overrides.

3. **Contamination & E-Waste Hazard Alerting:**
   - Automatically triggers a high-visibility safety alert banner when `e_waste` crosses the belt or `sorting_purity_percent < 95%`, with an opt-in Web Audio warning chime toggle.

4. **Hybrid Multi-Modal Diagnostic Inspector (`Photo / Live Camera / Video Clip`):**
   - **Semantic AI Vision + Zero-GPU Fallback:** Inspects real-world clutter, skies, and overlapping waste cleanly via Google Gemini Vision (`google-genai`, `gemini-3.1-flash-lite` primary / `gemini-3.5-flash-lite` fallback) when `GEMINI_API_KEY` is configured, while falling back cleanly to a sky/wall-guarded PIL + NumPy heuristic offline (`Zero-RAM overhead`).
   - **Static Photo / Belt Snapshot & Live Camera (`Webcam / Mobile`):** Upload PNG/JPEG/WebP, snapshot the belt, or scan items inside the `Center 64% x 68% ROI` reticle with EPA WARM v16 carbon attribution & disposal guidance (volatile RAM only, 0 frames stored).
   - **Client-Side Video Clip Analyzer (`.mp4 / .webm`) with Cross-Frame Deduplication:** Samples 6 keyframes cleanly in-browser and runs normalized **IoU + centroid** tracking across frames so stationary items never double-count `6x`.

5. **Interactive Guided Briefing & Game-Style UI Feature Map:**
   - **Briefing Modal:** Summarizes the problem, MRF case study, EPA WARM v16 measurement formula, prototype disclaimer, and **Render Free Tier ~30–45s wake-up note** on initial visit.
   - **UI Feature Map:** Toggleable game-style overlay marking `LIVE KPIs`, `TRIPWIRE FEED`, `UPLOAD / CAM / VIDEO`, `SNAPSHOT`, `CSV / JSON EXPORT`, and `WARM CALCULATOR` directly over the console.

6. **1-Click ESG Audit Log Export (`GET /api/stream/export`):**
   - Exports timestamped per-item crossings and EPA WARM calculations as downloadable **CSV** (`sortstream-audit-log.csv`) or full session telemetry **JSON** (`sortstream-audit-log.json`).

---

## 🏛️ System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│        CONVEYOR SIMULATOR / UPLOADED FRAME INPUT            │
│  (15 FPS Synthetic Belt Stream + Custom Image Inspector)    │
└──────────────────────────────┬──────────────────────────────┘
                               │ Frames (PIL + NumPy)
                               ▼
┌─────────────────────────────────────────────────────────────┐
│             VISION & TRIPWIRE TRACKING PIPELINE             │
│  - Region & Color/Edge Heuristic Segmentation (detector.py) │
│  - ByteTrack-Style IoU + Centroid Association (tracker.py)  │
│  - Virtual Tripwire Boundary Crossing (Zero Double-Count)   │
└──────────────────────────────┬──────────────────────────────┘
                               │ WasteDetectionEvent Stream
                               ▼
┌─────────────────────────────────────────────────────────────┐
│            FASTAPI CORE & EPA WARM v16 ENGINE               │
│  - Deterministic CO2e / kWh / m3 Accounting                 │
│  - Thread-Safe MJPEG Stream Manager & CSV/JSON Audit Export │
│  - Single-Service Static React SPA Serving                  │
└──────────────────────────────┬──────────────────────────────┘
                               │ REST Telemetry + MJPEG Feed
                               ▼
┌─────────────────────────────────────────────────────────────┐
│         INDUSTRIAL REACT OPERATIONS DASHBOARD               │
│  - Live 640x480 HUD Feed & Material Stream Breakdown        │
│  - E-Waste Hazard Alert Banner + Opt-in Audio Chime         │
│  - Single-Frame Inspector & Interactive EPA WARM Calculator │
└─────────────────────────────────────────────────────────────┘
```

> **Production MRF Upgrade Path:** The web deployment intentionally runs zero-GPU `PIL + NumPy` simulation & heuristic inspection so it deploys cleanly on free CPU instances (such as Render). Because `ConveyorTripwireTracker` and `EpawarmAccountingEngine` are decoupled from the input source, plugging in an RTSP industrial camera feed (`cv2.VideoCapture`) and trained YOLOv8/ONNX waste weights requires changing only the upstream frame/detection provider.

---

## 📐 EPA WARM v16 Material Factors

| Material Class                                    | Default Unit Mass | Landfill Factor (`EF_L`) | Recycling Factor (`EF_R`) | Net Avoided GHG (`kg CO₂e / kg`) | Energy Saved (`kWh / kg`) |
| :------------------------------------------------ | :---------------: | :----------------------: | :-----------------------: | :------------------------------: | :-----------------------: |
| **Aluminum Cans** (`aluminum_can`)                |      14.2 g       |           0.02           |           -9.13           |             **9.15**             |           14.0            |
| **PET Plastic #1** (`pet_plastic`)                |      23.8 g       |           0.04           |           -1.16           |             **1.20**             |            6.1            |
| **HDPE Plastic #2** (`hdpe_plastic`)              |      35.0 g       |           0.04           |           -0.92           |             **0.96**             |            5.4            |
| **Corrugated Cardboard** (`corrugated_cardboard`) |      65.0 g       |           0.23           |           -3.11           |             **3.34**             |            3.9            |
| **E-Waste / Electronics** (`e_waste`)             |      80.0 g       |           0.05           |           -1.85           |             **1.90**             |            7.2            |

---

## 📂 Project Structure

```
sortstream-ai/
├── .github/workflows/ci.yml              # Pytest + Vite build CI pipeline
├── render.yaml                           # Single-service Render deploy blueprint
├── demo_assets/                          # Sample frame & verification guide
├── backend/
│   ├── app/
│   │   ├── main.py                       # FastAPI routes, export, inspect & SPA serving
│   │   ├── config.py                     # App settings
│   │   ├── core/
│   │   │   ├── detector.py               # Conveyor generator, HUD & frame inspector
│   │   │   ├── gemini_vision.py          # Google Gemini Interactions vision adapter
│   │   │   └── tracker.py                # IoU + Centroid tripwire tracker
│   │   ├── schemas/
│   │   │   ├── metrics.py                # Telemetry & frame inspection schemas
│   │   │   └── waste_event.py            # MaterialCategory & WasteDetectionEvent
│   │   └── services/
│   │       ├── stream_manager.py         # Thread-safe MJPEG pacing & CSV/JSON export
│   │       └── warm_calculator.py        # EPA WARM v16 accounting engine
│   ├── tests/
│   │   ├── test_api.py                   # Endpoint, export & inspector tests
│   │   ├── test_cv_pipeline.py           # Tracker, pacing & segmentation tests
│   │   └── test_warm_engine.py           # EPA WARM formula unit tests
│   ├── .env.example
│   ├── requirements.txt
│   └── run_server.py
└── frontend/
    ├── public/
    │   ├── samples/                      # 1-click judge demo test photos
    │   ├── favicon.ico
    │   ├── og-card.jpg                   # 1200x630 OpenGraph social preview
    │   ├── robots.txt
    │   └── sitemap.xml
    ├── src/
    │   ├── components/
    │   │   ├── ContaminationAlertBanner.jsx
    │   │   ├── FeatureTourOverlay.jsx
    │   │   ├── FrameInspectorModal.jsx
    │   │   ├── MaterialBreakdown.jsx
    │   │   ├── Navbar.jsx
    │   │   ├── TelemetryCards.jsx
    │   │   ├── VideoFeed.jsx
    │   │   ├── WarmCalculatorModal.jsx
    │   │   └── WelcomeGuideModal.jsx
    │   ├── App.jsx
    │   └── main.jsx
    ├── package.json
    └── vite.config.js
```

---

## 🛠️ Local Quick Start

### 1. Prerequisites

- **Python:** 3.11+
- **Node.js:** 20+

### 2. Backend & Unified Production Mode

```bash
cd frontend && npm ci && npm run build
cd ../backend
pip install -r requirements.txt
# Optional (for Semantic AI Vision on real-world photos/videos): copy .env.example to .env
cp .env.example .env
python run_server.py
```

_App & API run together at `http://localhost:8000` (Swagger API docs at `/docs`, health check at `/health`). Set `GEMINI_API_KEY` in environment variables (e.g. Render Dashboard or local gitignored `backend/.env`) to enable Gemini Semantic Vision; without it, SortStream automatically uses the offline deterministic/heuristic fallback. On the live Render Free Tier deployment (`https://sortstream-ai.onrender.com/`), please allow ~30–45 seconds on the very first cold-start request._

### 3. Run Tests

```bash
cd backend
pytest -v tests/
```

---

## 📜 Attributions & License

- **Google Gemini API (`google-genai`):** Optional third-party semantic object-detection backend for real-world photo & video inspection (`gemini-3.1-flash-lite` / `gemini-3.5-flash-lite`), paired with SortStream's custom EPA WARM engine and IoU tripwire tracker.
- **U.S. EPA WARM v16:** Official lifecycle GHG and energy savings methodology.
- **Sample Media:** MRF facility sample photo (`frontend/public/samples/real_mrf_line.jpg`) via [Michael Barera](https://commons.wikimedia.org/wiki/File:Materials_Recovery_Facility_April_2015_11.jpg) (CC BY-SA 4.0).
- Open-source under the [MIT License](LICENSE).
