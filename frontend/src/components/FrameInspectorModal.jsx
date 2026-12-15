import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  X,
  ScanSearch,
  Upload,
  Camera,
  ShieldAlert,
  Leaf,
  Zap,
  Scale,
  Boxes,
  AlertCircle,
  Video,
  Film,
  Square,
  Play,
  RefreshCw,
  Sparkles,
  Cpu,
  KeyRound,
} from "lucide-react";

const LABEL_MAP = {
  aluminum_can: "Aluminum Can",
  pet_plastic: "PET Plastic (#1)",
  hdpe_plastic: "HDPE Plastic (#2)",
  corrugated_cardboard: "Corrugated Cardboard",
  e_waste: "E-Waste / Hazard",
  unknown: "Unclassified",
};

const DEMO_SAMPLE_PRESETS = [
  {
    id: "mrf",
    label: "Test Real MRF Belt",
    url: "/samples/real_mrf_line.jpg",
    filename: "real_mrf_line.jpg",
    badge: "Gemini AI",
  },
  {
    id: "dump",
    label: "Test Polythene Dump",
    url: "/samples/landfill_audit_sample.jpg",
    filename: "landfill_audit_sample.jpg",
    badge: "Gemini AI",
  },
  {
    id: "palette",
    label: "Test Conveyor Palette",
    url: "/samples/conveyor_palette.jpg",
    filename: "conveyor_palette.jpg",
    badge: "Zero-Key CV",
  },
];

function computeBoxIoU(boxA, boxB) {
  const xA = Math.max(boxA[0], boxB[0]);
  const yA = Math.max(boxA[1], boxB[1]);
  const xB = Math.min(boxA[2], boxB[2]);
  const yB = Math.min(boxA[3], boxB[3]);
  const interArea = Math.max(0, xB - xA) * Math.max(0, yB - yA);
  if (interArea <= 0) return 0;
  const areaA = Math.max(1e-6, (boxA[2] - boxA[0]) * (boxA[3] - boxA[1]));
  const areaB = Math.max(1e-6, (boxB[2] - boxB[0]) * (boxB[3] - boxB[1]));
  return interArea / (areaA + areaB - interArea);
}

/**
 * Deduplicates waste detections across sampled video keyframes via normalized IoU + centroid
 * association (mirroring ConveyorTripwireTracker) so stationary scenes do not double-count 6x.
 */
function deduplicateClipSamples(samples) {
  const tracks = [];
  let rawHits = 0;

  for (const sample of samples) {
    const rep = sample.report;
    const w = Math.max(1, rep.image_width || 640);
    const h = Math.max(1, rep.image_height || 480);

    for (const det of rep.detections || []) {
      rawHits += 1;
      const [x1, y1, x2, y2] = det.bounding_box || [0, 0, 0, 0];
      const normBox = [x1 / w, y1 / h, x2 / w, y2 / h];
      const cx = (normBox[0] + normBox[2]) / 2;
      const cy = (normBox[1] + normBox[3]) / 2;
      const label = (det.item_label || "").trim().toLowerCase();

      let matched = null;
      let bestScore = -1;
      for (const tr of tracks) {
        if (tr.material !== det.material) continue;
        const iou = computeBoxIoU(normBox, tr.normBox);
        const dist = Math.hypot(cx - tr.cx, cy - tr.cy);
        const sameLabel = label && tr.label && label === tr.label;
        const distLimit = sameLabel ? 0.18 : 0.12;
        if (iou >= 0.22 || dist <= distLimit) {
          const score = iou + (1 - dist);
          if (score > bestScore) {
            bestScore = score;
            matched = tr;
          }
        }
      }

      if (matched) {
        matched.normBox = normBox;
        matched.cx = cx;
        matched.cy = cy;
        if ((det.confidence || 0) > matched.confidence) {
          matched.confidence = det.confidence || 0;
        }
      } else {
        tracks.push({
          material: det.material,
          label,
          normBox,
          cx,
          cy,
          confidence: det.confidence || 0,
          massGrams: det.mass_grams || 0,
          co2e: det.avoided_co2e_kg || 0,
          kwh: det.energy_saved_kwh || 0,
          isHazardous: !!det.is_hazardous,
        });
      }
    }
  }

  return tracks.reduce(
    (acc, tr) => ({
      uniqueItems: acc.uniqueItems + 1,
      rawHits,
      co2e: acc.co2e + tr.co2e,
      kwh: acc.kwh + tr.kwh,
      hazards: acc.hazards + (tr.isHazardous ? 1 : 0),
    }),
    { uniqueItems: 0, rawHits, co2e: 0, kwh: 0, hazards: 0 },
  );
}

const TAB_ITEMS = [
  { id: "photo", label: "Photo / Belt Snapshot", icon: Upload },
  { id: "webcam", label: "Live Camera (Webcam / Mobile)", icon: Camera },
  { id: "video", label: "Video Clip Analyzer (.mp4)", icon: Film },
];

function canvasToJpegBlob(canvas, quality = 0.85) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not capture frame buffer."));
      },
      "image/jpeg",
      quality,
    );
  });
}

function seekVideoElement(video, targetTime) {
  return new Promise((resolve) => {
    if (!Number.isFinite(targetTime)) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("seeked", finish);
      resolve();
    };
    video.addEventListener("seeked", finish, { once: true });
    video.currentTime = targetTime;
    setTimeout(finish, 900);
  });
}

export default function FrameInspectorModal({ isOpen, onClose }) {
  const fileInputRef = useRef(null);
  const videoFileInputRef = useRef(null);
  const webcamVideoRef = useRef(null);
  const uploadedVideoRef = useRef(null);
  const canvasRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const inFlightRef = useRef(false);

  const [activeTab, setActiveTab] = useState("photo");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);

  // Webcam state
  const [webcamActive, setWebcamActive] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [centerRoiOnly, setCenterRoiOnly] = useState(true);

  // Video clip analysis state
  const [videoUrl, setVideoUrl] = useState(null);
  const [videoName, setVideoName] = useState("");
  const [samplingProgress, setSamplingProgress] = useState(null);
  const [videoSamples, setVideoSamples] = useState([]);

  // Optional session-only user-provided Gemini API key (never saved to storage)
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [customGeminiKey, setCustomGeminiKey] = useState("");

  const stopWebcam = useCallback(() => {
    setAutoScan(false);
    setWebcamActive(false);
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = null;
    }
  }, []);

  const clearVideoClip = useCallback(() => {
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
    }
    setVideoUrl(null);
    setVideoName("");
    setVideoSamples([]);
    setSamplingProgress(null);
  }, [videoUrl]);

  useEffect(() => {
    if (!isOpen) {
      stopWebcam();
      return undefined;
    }
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        stopWebcam();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, stopWebcam, onClose]);

  useEffect(() => {
    return () => {
      stopWebcam();
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [stopWebcam, videoUrl]);

  const runInspection = useCallback(
    async ({ file = null, source = "upload", roiMode = "full", silent = false }) => {
      if (inFlightRef.current) return null;
      inFlightRef.current = true;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const formData = new FormData();
        formData.append("source", source);
        formData.append("roi_mode", roiMode);
        if (file) {
          formData.append("file", file);
        }

        const headers = {};
        if (customGeminiKey.trim()) {
          headers["X-Gemini-Api-Key"] = customGeminiKey.trim();
        }

        const res = await fetch("/api/stream/inspect-frame", {
          method: "POST",
          headers,
          body: formData,
        });

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.detail || `Inspection failed (${res.status})`);
        }

        const data = await res.json();
        setReport(data);
        return data;
      } catch (err) {
        setError(err.message || "Failed to inspect image frame.");
        return null;
      } finally {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [customGeminiKey],
  );

  const captureElementToBlob = useCallback(async (videoEl, cropCenter) => {
    const vw = videoEl?.videoWidth || 0;
    const vh = videoEl?.videoHeight || 0;
    if (!vw || !vh) {
      throw new Error("Video frame not ready yet.");
    }
    const sx = cropCenter ? Math.round(vw * 0.18) : 0;
    const sy = cropCenter ? Math.round(vh * 0.16) : 0;
    const sw = cropCenter ? Math.round(vw * 0.64) : vw;
    const sh = cropCenter ? Math.round(vh * 0.68) : vh;

    const scale = Math.min(1, 640 / Math.max(sw, sh));
    const dw = Math.max(64, Math.round(sw * scale));
    const dh = Math.max(64, Math.round(sh * scale));

    const canvas = canvasRef.current || document.createElement("canvas");
    canvasRef.current = canvas;
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, dw, dh);
    return canvasToJpegBlob(canvas, 0.85);
  }, []);

  const handleStartWebcam = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        "Browser camera API is unavailable here. Please test Photo Upload or Video Clip mode instead.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      mediaStreamRef.current = stream;
      setWebcamActive(true);
      requestAnimationFrame(() => {
        if (webcamVideoRef.current) {
          webcamVideoRef.current.srcObject = stream;
          webcamVideoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setError(
        `Camera access unavailable (${err?.message || "permission denied"}). Use Photo or Video Clip upload to test items cleanly.`,
      );
    }
  };

  const scanWebcamFrame = useCallback(
    async (silent = false) => {
      if (!webcamVideoRef.current || !webcamActive) return;
      try {
        const blob = await captureElementToBlob(
          webcamVideoRef.current,
          centerRoiOnly,
        );
        const file = new File([blob], "webcam-scan.jpg", {
          type: "image/jpeg",
        });
        await runInspection({
          file,
          source: "webcam",
          roiMode: "full",
          silent,
        });
      } catch (err) {
        if (!silent) setError(err.message);
      }
    },
    [webcamActive, centerRoiOnly, captureElementToBlob, runInspection],
  );

  useEffect(() => {
    if (!autoScan || !webcamActive || activeTab !== "webcam") return;
    const id = setInterval(() => {
      scanWebcamFrame(true);
    }, 1500);
    return () => clearInterval(id);
  }, [autoScan, webcamActive, activeTab, scanWebcamFrame]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      runInspection({ file, source: "upload" });
    }
    e.target.value = "";
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      runInspection({ file, source: "upload" });
    }
  };

  const runSamplePreset = async (preset) => {
    if (loading || inFlightRef.current) return;
    setError(null);
    try {
      const resp = await fetch(preset.url);
      if (!resp.ok) {
        throw new Error(`Could not load sample image (${resp.status}).`);
      }
      const blob = await resp.blob();
      const file = new File([blob], preset.filename, {
        type: blob.type || "image/jpeg",
      });
      await runInspection({ file, source: "upload", roiMode: "full" });
    } catch (err) {
      setError(err.message || "Failed to load built-in demo sample.");
    }
  };

  const handleVideoFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearVideoClip();
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    setVideoName(file.name);
    setError(null);
    e.target.value = "";
  };

  const analyzeCurrentVideoFrame = async () => {
    if (!uploadedVideoRef.current) return;
    try {
      const blob = await captureElementToBlob(uploadedVideoRef.current, false);
      const file = new File([blob], "video-frame.jpg", { type: "image/jpeg" });
      await runInspection({ file, source: "video_frame", roiMode: "full" });
    } catch (err) {
      setError(err.message);
    }
  };

  const sampleVideoTimeline = async () => {
    const videoEl = uploadedVideoRef.current;
    if (!videoEl || !videoEl.duration || !Number.isFinite(videoEl.duration)) {
      setError("Video metadata not loaded yet. Wait a second or press Play.");
      return;
    }
    videoEl.pause();
    const count = 6;
    const samples = [];
    setError(null);
    setVideoSamples([]);

    for (let idx = 0; idx < count; idx++) {
      const frac = 0.1 + (0.8 * idx) / (count - 1);
      const ts = Math.max(0.05, Math.min(videoEl.duration - 0.05, videoEl.duration * frac));
      setSamplingProgress(`Sampling keyframe ${idx + 1} / ${count} (${ts.toFixed(1)}s)...`);
      await seekVideoElement(videoEl, ts);
      try {
        const blob = await captureElementToBlob(videoEl, false);
        const file = new File([blob], `clip-${idx}.jpg`, { type: "image/jpeg" });
        const res = await runInspection({
          file,
          source: "video_frame",
          roiMode: "full",
          silent: true,
        });
        if (res) {
          samples.push({ timestamp: ts, report: res });
          setVideoSamples([...samples]);
        }
      } catch (err) {
        setError(err.message);
        break;
      }
      if (idx < count - 1) {
        await new Promise((r) => setTimeout(r, 180));
      }
    }
    setSamplingProgress(null);
  };

  if (!isOpen) return null;

  const clipTotals = deduplicateClipSamples(videoSamples);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-4xl max-h-[92vh] rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/60">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-400">
              <ScanSearch className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">
                Multi-Modal Waste Diagnostic Inspector
              </h3>
              <p className="text-xs text-zinc-300">
                Inspect photos, live webcam/phone feeds, or uploaded video clips with EPA WARM v16 math
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopWebcam();
              onClose();
            }}
            aria-label="Close frame inspector modal"
            className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-zinc-800/80 bg-zinc-900/30 flex flex-wrap gap-2">
          {TAB_ITEMS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id !== "webcam") stopWebcam();
                  if (tab.id !== activeTab) {
                    setReport(null);
                    setError(null);
                  }
                  setActiveTab(tab.id);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                  active
                    ? "bg-sky-500/20 text-sky-200 border-sky-400/60"
                    : "bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* TAB 1: Photo / Belt Snapshot */}
          {activeTab === "photo" && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className="cursor-pointer rounded-xl border border-dashed border-zinc-700 hover:border-sky-400/70 bg-zinc-900/50 hover:bg-zinc-900 p-4 flex items-center gap-3 transition-colors"
                >
                  <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-400">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-zinc-100">
                      Upload Waste Image
                    </p>
                    <p className="text-xs text-zinc-400">
                      Click or drop PNG, JPEG, or WebP (max 10 MB)
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => runInspection({ source: "live_snapshot" })}
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 p-4 flex items-center gap-3 text-left transition-colors"
                >
                  <div className="p-2.5 rounded-lg bg-emerald-500/20 border border-emerald-500/30 text-emerald-300">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Inspect Live Conveyor Frame
                    </p>
                    <p className="text-xs text-emerald-300/90">
                      Capture active Conveyor 01 belt snapshot &amp; classify objects
                    </p>
                  </div>
                </button>
              </div>

              {/* 1-Click Built-In Judge Samples */}
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-mono-code text-zinc-300">
                  Quick Judge Samples (1-click, no upload needed):
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {DEMO_SAMPLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={loading}
                      onClick={() => runSamplePreset(preset)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-[11px] font-medium text-zinc-100 flex items-center gap-1.5 transition-colors"
                    >
                      <span>{preset.label}</span>
                      <span className="text-[9px] font-mono-code px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                        {preset.badge}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Live Camera Scanner */}
          {activeTab === "webcam" && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-zinc-300">
                  <span className="font-semibold text-white">Live Camera Mode:</span>{" "}
                  Hold 1–2 items inside the green center box against a plain surface for clean reading.
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[11px] text-zinc-300 flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={centerRoiOnly}
                      onChange={(e) => setCenterRoiOnly(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>Center Scan Zone</span>
                  </label>
                  {!webcamActive ? (
                    <button
                      type="button"
                      onClick={handleStartWebcam}
                      className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Start Camera</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => scanWebcamFrame(false)}
                        disabled={loading}
                        className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Scan Item Now</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAutoScan((v) => !v)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 ${
                          autoScan
                            ? "bg-amber-500/20 border-amber-400 text-amber-200"
                            : "bg-zinc-800 border-zinc-700 text-zinc-200"
                        }`}
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${autoScan ? "animate-spin" : ""}`}
                        />
                        <span>{autoScan ? "Auto-Scan ON" : "Auto-Scan (1.5s)"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopWebcam}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {webcamActive && (
                <div className="relative rounded-xl overflow-hidden bg-black border border-zinc-800 max-h-[290px] flex items-center justify-center">
                  <video
                    ref={webcamVideoRef}
                    playsInline
                    muted
                    className="w-full max-h-[290px] object-contain"
                  />
                  {centerRoiOnly && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-[18%] inset-y-[16%] border-2 border-dashed border-emerald-400/90 rounded-xl pointer-events-none flex items-end justify-center pb-2"
                    >
                      <span className="px-2 py-0.5 rounded bg-black/75 text-[10px] font-mono-code text-emerald-300">
                        HOLD ITEM INSIDE SCAN ZONE
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Video Clip Analyzer */}
          {activeTab === "video" && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-zinc-300">
                  <span className="font-semibold text-white">Client-Side Video Sampler:</span>{" "}
                  Upload an <span className="font-mono-code">.mp4</span> or{" "}
                  <span className="font-mono-code">.webm</span> clip—frames sample in your browser with zero server video bloat.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => videoFileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{videoUrl ? "Change Video" : "Upload Video Clip"}</span>
                  </button>
                  <input
                    ref={videoFileInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    onChange={handleVideoFileSelect}
                    className="hidden"
                  />
                </div>
              </div>

              {videoUrl && (
                <div className="space-y-3">
                  <div className="rounded-xl overflow-hidden bg-black border border-zinc-800">
                    <video
                      ref={uploadedVideoRef}
                      src={videoUrl}
                      controls
                      className="w-full max-h-[250px] mx-auto"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono-code text-zinc-400 truncate max-w-xs">
                      Loaded: {videoName}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={loading || !!samplingProgress}
                        onClick={analyzeCurrentVideoFrame}
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-100 flex items-center gap-1.5"
                      >
                        <Camera className="w-3.5 h-3.5 text-sky-400" />
                        <span>Inspect Current Frame</span>
                      </button>
                      <button
                        type="button"
                        disabled={loading || !!samplingProgress}
                        onClick={sampleVideoTimeline}
                        className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Auto-Sample 6 Keyframes</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {samplingProgress && (
                <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs font-mono-code text-sky-200">
                  {samplingProgress}
                </div>
              )}

              {videoSamples.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-code">
                    <span className="text-emerald-300 font-semibold">
                      Deduplicated Summary ({videoSamples.length} keyframes):{" "}
                      {clipTotals.uniqueItems} unique item
                      {clipTotals.uniqueItems === 1 ? "" : "s"}{" "}
                      <span className="text-zinc-400 font-normal">
                        ({clipTotals.rawHits} frame hits tracked)
                      </span>
                    </span>
                    <span className="text-zinc-200">
                      {clipTotals.co2e.toFixed(4)} kg CO₂e • {clipTotals.kwh.toFixed(3)} kWh
                      {clipTotals.hazards > 0 ? ` • ${clipTotals.hazards} HAZARD(s)` : ""}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {videoSamples.map((sample, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setReport(sample.report)}
                        className="rounded-lg border border-zinc-700 hover:border-emerald-400 bg-zinc-900 overflow-hidden text-left transition-colors"
                      >
                        <img
                          src={sample.report.annotated_image_data_url}
                          alt={`Keyframe at ${sample.timestamp.toFixed(1)}s`}
                          className="w-full h-14 object-cover"
                        />
                        <div className="px-1.5 py-1 text-[10px] font-mono-code text-zinc-300 flex justify-between">
                          <span>{sample.timestamp.toFixed(1)}s</span>
                          <span className="text-emerald-300">{sample.report.items_detected}x</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {loading && (
            <div className="p-6 rounded-xl border border-zinc-800 bg-zinc-900/40 text-center text-sm text-zinc-300 font-mono-code">
              Running Semantic Vision AI / PIL+NumPy waste segmentation &amp; EPA WARM v16 carbon attribution...
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {report && !loading && (
            <div className="space-y-4">
              {/* Engine Transparency Badge */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-mono-code ${
                    report.engine_mode === "gemini_vision"
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : report.engine_mode === "synthetic_conveyor"
                        ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                        : "bg-amber-500/15 border-amber-500/40 text-amber-200"
                  }`}
                >
                  {report.engine_mode === "gemini_vision" ? (
                    <Sparkles className="w-3.5 h-3.5" />
                  ) : (
                    <Cpu className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Engine: {report.engine_label || "Offline Zero-GPU Heuristic"}
                  </span>
                </div>
                {report.engine_mode === "heuristic_fallback" && (
                  <span className="text-[11px] text-zinc-400">
                    Offline fallback active — set GEMINI_API_KEY for messy outdoor scenes
                  </span>
                )}
              </div>

              {report.hazardous_detected && (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-xs text-rose-100 flex items-center gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <span>
                    <strong>Hazard Detected:</strong> {report.hazardous_count}{" "}
                    E-Waste / electronics{" "}
                    {report.hazardous_count === 1 ? "item" : "items"} flagged
                    for quarantine diversion.
                  </span>
                </div>
              )}

              {/* Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono-code text-zinc-400 mb-1">
                    <Boxes className="w-3.5 h-3.5 text-sky-400" />
                    <span>DETECTED</span>
                  </div>
                  <div className="text-xl font-bold font-mono-code text-white">
                    {report.items_detected}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono-code text-zinc-400 mb-1">
                    <Scale className="w-3.5 h-3.5 text-zinc-300" />
                    <span>EST. MASS</span>
                  </div>
                  <div className="text-xl font-bold font-mono-code text-white">
                    {report.total_mass_kg.toFixed(3)}{" "}
                    <span className="text-xs text-zinc-400">kg</span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-900/70 border border-emerald-500/30">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono-code text-emerald-400 mb-1">
                    <Leaf className="w-3.5 h-3.5" />
                    <span>AVOIDED GHG</span>
                  </div>
                  <div className="text-xl font-bold font-mono-code text-white">
                    {report.total_avoided_co2e_kg.toFixed(4)}{" "}
                    <span className="text-xs text-emerald-400">kg CO₂e</span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-900/70 border border-amber-500/30">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono-code text-amber-400 mb-1">
                    <Zap className="w-3.5 h-3.5" />
                    <span>ENERGY SAVED</span>
                  </div>
                  <div className="text-xl font-bold font-mono-code text-white">
                    {report.total_energy_saved_kwh.toFixed(3)}{" "}
                    <span className="text-xs text-amber-400">kWh</span>
                  </div>
                </div>
              </div>

              {/* Annotated Preview + Detection List */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-7 rounded-xl border border-zinc-800 bg-black overflow-hidden">
                  <img
                    src={report.annotated_image_data_url}
                    alt="Annotated waste inspection result"
                    className="w-full h-auto object-contain max-h-[340px] mx-auto"
                  />
                </div>

                <div className="lg:col-span-5 space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {report.detections.length === 0 ? (
                    <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/50 text-xs text-zinc-300">
                      No distinct foreground recyclable objects segmented above
                      noise threshold. Hold item closer inside the scan box
                      against a neutral background or test a higher-contrast frame.
                    </div>
                  ) : (
                    report.detections.map((item) => (
                      <div
                        key={item.item_index}
                        className={`p-3 rounded-xl border text-xs ${
                          item.is_hazardous
                            ? "bg-rose-950/30 border-rose-500/40"
                            : "bg-zinc-900/60 border-zinc-800"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold text-zinc-100 mb-1">
                          <span className="truncate">
                            #{item.item_index}{" "}
                            {LABEL_MAP[item.material] || item.material}
                            {item.item_label ? (
                              <span className="ml-1.5 text-[10px] font-normal text-sky-300">
                                ({item.item_label})
                              </span>
                            ) : null}
                          </span>
                          <span className="font-mono-code text-emerald-400 flex-shrink-0">
                            {Math.round(item.confidence * 100)}% conf
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1 text-[11px] font-mono-code text-zinc-300">
                          <span>{item.mass_grams.toFixed(1)}g</span>
                          <span className="text-emerald-300">
                            {item.avoided_co2e_kg.toFixed(4)} kg CO₂e
                          </span>
                          <span className="text-right text-amber-300">
                            {item.energy_saved_kwh.toFixed(3)} kWh
                          </span>
                        </div>
                        {item.disposal_guidance && (
                          <p
                            className={`mt-1.5 text-[10px] font-mono-code px-2 py-0.5 rounded inline-block ${
                              item.is_hazardous
                                ? "bg-rose-500/20 text-rose-200 border border-rose-500/30"
                                : "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                            }`}
                          >
                            {item.disposal_guidance}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-zinc-800/80 bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono-code">
              Hybrid Gemini Vision + Zero-GPU Fallback • Volatile RAM (0 frames stored)
            </span>
            <button
              type="button"
              onClick={() => setShowKeyInput((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-zinc-700 hover:border-zinc-500 text-[11px] text-zinc-300"
            >
              <KeyRound className="w-3 h-3 text-amber-400" />
              <span>{customGeminiKey ? "Custom Key Set" : "Custom API Key"}</span>
            </button>
            {showKeyInput && (
              <input
                type="password"
                value={customGeminiKey}
                onChange={(e) => setCustomGeminiKey(e.target.value)}
                placeholder="Optional Gemini API Key (session memory only)"
                aria-label="Optional Gemini API key"
                className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-100 w-56 focus:outline-none focus:border-emerald-400"
              />
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              stopWebcam();
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
