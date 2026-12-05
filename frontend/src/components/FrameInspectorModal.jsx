import React, { useRef, useState } from "react";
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
} from "lucide-react";

const LABEL_MAP = {
  aluminum_can: "Aluminum Can",
  pet_plastic: "PET Plastic (#1)",
  hdpe_plastic: "HDPE Plastic (#2)",
  corrugated_cardboard: "Corrugated Cardboard",
  e_waste: "E-Waste / Hazard",
  unknown: "Unclassified",
};

export default function FrameInspectorModal({ isOpen, onClose }) {
  const fileInputRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);

  if (!isOpen) return null;

  const runInspection = async ({ file = null, source = "upload" }) => {
    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("source", source);
      if (file) {
        formData.append("file", file);
      }

      const res = await fetch("/api/stream/inspect-frame", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Inspection failed (${res.status})`);
      }

      const data = await res.json();
      setReport(data);
    } catch (err) {
      setError(err.message || "Failed to inspect image frame.");
    } finally {
      setLoading(false);
    }
  };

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-4xl max-h-[90vh] rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/60">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-400">
              <ScanSearch className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">
                Single-Frame Waste Diagnostic Inspector
              </h3>
              <p className="text-xs text-zinc-300">
                Color & edge heuristic region analyzer with deterministic EPA
                WARM v16 impact estimation
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close frame inspector modal"
            className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Action Strip */}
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
                  Capture active Conveyor 01 belt snapshot & classify objects
                </p>
              </div>
            </button>
          </div>

          {loading && (
            <div className="p-6 rounded-xl border border-zinc-800 bg-zinc-900/40 text-center text-sm text-zinc-300 font-mono-code">
              Running PIL + NumPy edge-barrier segmentation & EPA WARM v16
              carbon attribution...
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
                      noise threshold. Try an image with higher contrast or
                      capture a populated conveyor frame.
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
                        <div className="flex items-center justify-between font-semibold text-zinc-100 mb-1">
                          <span>
                            #{item.item_index}{" "}
                            {LABEL_MAP[item.material] || item.material}
                          </span>
                          <span className="font-mono-code text-emerald-400">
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
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-zinc-800/80 bg-zinc-950/60 flex items-center justify-between text-xs text-zinc-400">
          <span className="font-mono-code">
            Color & Edge Heuristic Prototype (Zero-GPU PIL + NumPy) •
            YOLOv8/ONNX Drop-in Ready
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
