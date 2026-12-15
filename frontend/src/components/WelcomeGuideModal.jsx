import React, { useEffect, useRef } from "react";
import {
  X,
  Compass,
  Play,
  ShieldAlert,
  Leaf,
  Server,
  ScanSearch,
  Lock,
} from "lucide-react";

/**
 * Accessible native <dialog> project briefing presented on initial visit (and
 * reopenable from the Navbar) covering problem framing, EPA WARM v16 measurement,
 * Render Free Tier wake-up expectations, and prototype disclaimers.
 */
export default function WelcomeGuideModal({
  isOpen,
  onClose,
  onStartTour,
  onOpenInspector,
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    // Fallback light-dismiss where HTMLDialogElement closedBy is unavailable (Safari)
    let cleanupOutside = () => {};
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      const onDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupOutside();
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="welcome-guide-title"
      className="w-full max-w-3xl rounded-2xl border border-zinc-800 bg-[#0b0d14] text-zinc-100 shadow-2xl p-0 overflow-hidden"
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-lg">
            🌿
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1
                id="welcome-guide-title"
                className="text-base sm:text-lg font-bold text-white"
              >
                SortStream AI — Briefing & Quick-Start Guide
              </h1>
              <span className="text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Arbiter Hacks V1 • Rethinking Waste
              </span>
            </div>
            <p className="text-xs text-zinc-300 mt-0.5">
              Zero-double-counting MRF conveyor tracker & EPA WARM v16 carbon console
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close project briefing"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Body */}
      <div className="p-6 space-y-4 max-h-[70dvh] overflow-y-auto text-xs leading-relaxed">
        {/* Problem & Measurement */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/50 space-y-1.5">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              Real-World Problem & Case Study
            </h2>
            <p className="text-zinc-300">
              In Material Recovery Facilities (MRFs), items move at 15–30 FPS.
              Naive frame-by-frame classifiers count the same aluminum can 15x
              and miss lithium e-waste before baler thermal fires spark.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-emerald-500/25 bg-emerald-950/20 space-y-1.5">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Leaf className="w-4 h-4 text-emerald-400" />
              How Waste Impact Is Measured
            </h2>
            <p className="text-zinc-300">
              A persistent <span className="font-mono-code text-emerald-300">IoU + Centroid</span>{" "}
              tracker counts each item once at the{" "}
              <span className="font-mono-code text-emerald-300">Y=240px</span>{" "}
              tripwire, then calculates{" "}
              <span className="font-mono-code text-zinc-100">ΔE = M · (EF_L − EF_R)</span>{" "}
              (kg CO₂e, kWh, BTU, m³ diverted) via U.S. EPA WARM v16.
            </p>
          </div>
        </div>

        {/* Interactive Feature Overview */}
        <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/40 space-y-2">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <ScanSearch className="w-4 h-4 text-sky-400" />
            4 Ways to Test Right Now (No Setup Required)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-zinc-300">
            <div className="p-2.5 rounded-lg bg-zinc-950/80 border border-zinc-800/80">
              <span className="font-semibold text-emerald-300">1. Live Tripwire Feed:</span>{" "}
              Watch synthetic MRF items cross <span className="font-mono-code">Y=240px</span> and trigger red E-Waste hazard alerts.
            </div>
            <div className="p-2.5 rounded-lg bg-zinc-950/80 border border-zinc-800/80">
              <span className="font-semibold text-sky-300">2. Photo, Live Camera &amp; Video:</span>{" "}
              Upload waste photos, hold cans/bottles to your webcam, or auto-sample an <span className="font-mono-code">.mp4</span> clip for disposal &amp; CO₂e impact.
            </div>
            <div className="p-2.5 rounded-lg bg-zinc-950/80 border border-zinc-800/80">
              <span className="font-semibold text-amber-300">3. Interactive EPA Calculator:</span>{" "}
              Model custom quantities & weights into kWh and miles driven avoided.
            </div>
            <div className="p-2.5 rounded-lg bg-zinc-950/80 border border-zinc-800/80">
              <span className="font-semibold text-indigo-300">4. CSV / JSON Audit Export:</span>{" "}
              Download timestamped ESG audit logs directly from Material Breakdown.
            </div>
          </div>
        </div>

        {/* Disclaimers & Render Notice */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-950/15 space-y-1">
            <p className="font-semibold text-amber-300 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5" />
              Render Free Tier Hosting Notice
            </p>
            <p className="text-zinc-300">
              If this demo server has been idle, the Render Free Tier container
              may pause for ~30–45 seconds on first load while spinning up.
              Subsequent frames stream at 15 FPS.
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-zinc-700/80 bg-zinc-900/60 space-y-1">
            <p className="font-semibold text-zinc-100 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-sky-400" />
              Prototype & Privacy Disclaimer
            </p>
            <p className="text-zinc-300">
              Live feed runs a zero-GPU PIL + NumPy conveyor simulation, while
              the Multi-Modal Inspector supports Semantic AI Vision (Google Gemini
              when configured) with deterministic offline heuristic fallback. Images
              process in volatile RAM only—nothing is stored.
            </p>
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="px-6 py-4 border-t border-zinc-800 bg-zinc-900/60 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] font-mono-code text-zinc-400">
          Tip: You can reopen this briefing or the UI feature map anytime from the header.
        </span>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenInspector && (
            <button
              type="button"
              onClick={() => {
                dialogRef.current?.close();
                onOpenInspector();
              }}
              className="px-3.5 py-2 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-semibold text-sky-200 transition-colors flex items-center gap-1.5"
            >
              <ScanSearch className="w-3.5 h-3.5 text-sky-400" />
              <span>Open Frame Inspector</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              dialogRef.current?.close();
              onClose();
            }}
            className="px-4 py-2 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-100 transition-colors flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5 text-emerald-400" />
            <span>Skip to Console</span>
          </button>

          <button
            type="button"
            autoFocus
            onClick={() => {
              dialogRef.current?.close();
              onStartTour();
            }}
            className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 text-xs font-bold shadow-lg shadow-emerald-500/20 transition-colors flex items-center gap-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-300"
          >
            <Compass className="w-4 h-4" />
            <span>Launch Game-Style UI Map</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
