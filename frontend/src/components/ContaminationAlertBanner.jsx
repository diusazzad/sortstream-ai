import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Volume2,
  VolumeX,
  X,
  ShieldAlert,
} from "lucide-react";

function playHazardChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [660, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.08, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.13);
    });
  } catch {
    // Ignore audio context restrictions gracefully
  }
}

export default function ContaminationAlertBanner({ telemetry }) {
  const eWasteCount = telemetry?.breakdown_by_material?.e_waste?.count ?? 0;
  const purity = telemetry?.sorting_purity_percent ?? 100.0;

  const [audioEnabled, setAudioEnabled] = useState(false);
  const [dismissedAtCount, setDismissedAtCount] = useState(-1);
  const prevEWasteRef = useRef(0);

  useEffect(() => {
    if (eWasteCount > prevEWasteRef.current) {
      if (audioEnabled) {
        playHazardChime();
      }
      if (dismissedAtCount >= 0 && eWasteCount > dismissedAtCount) {
        setDismissedAtCount(-1);
      }
    }
    if (eWasteCount === 0) {
      setDismissedAtCount(-1);
    }
    prevEWasteRef.current = eWasteCount;
  }, [eWasteCount, audioEnabled, dismissedAtCount]);

  const hasHazard = eWasteCount > 0;
  const hasPurityDrop = purity < 95.0;

  if ((!hasHazard && !hasPurityDrop) || dismissedAtCount === eWasteCount) {
    return null;
  }

  return (
    <div
      role="alert"
      className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg transition-all ${
        hasHazard
          ? "bg-rose-950/50 border-rose-500/50 text-rose-100"
          : "bg-amber-950/50 border-amber-500/50 text-amber-100"
      }`}
    >
      <div className="flex items-start sm:items-center gap-3">
        <div
          className={`p-2 rounded-lg border flex-shrink-0 ${
            hasHazard
              ? "bg-rose-500/20 border-rose-400/40 text-rose-300 animate-pulse"
              : "bg-amber-500/20 border-amber-400/40 text-amber-300"
          }`}
        >
          {hasHazard ? (
            <ShieldAlert className="w-5 h-5" />
          ) : (
            <AlertTriangle className="w-5 h-5" />
          )}
        </div>

        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold font-mono-code uppercase tracking-wider">
              {hasHazard
                ? `HAZARDOUS E-WASTE INTERCEPTED (${eWasteCount} ${
                    eWasteCount === 1 ? "UNIT" : "UNITS"
                  })`
                : `STREAM PURITY WARNING (${purity.toFixed(1)}%)`}
            </span>
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-mono-code border ${
                hasHazard
                  ? "bg-rose-500/20 border-rose-400/40 text-rose-200"
                  : "bg-amber-500/20 border-amber-400/40 text-amber-200"
              }`}
            >
              CONVEYOR 01 SAFETY PROTOCOL
            </span>
          </div>
          <p className="text-xs text-zinc-200">
            {hasHazard
              ? "Pneumatic diverter flagged lithium / electronics unit on Conveyor 01. Quarantine before baling to avoid compactor thermal ignition."
              : "Sorting purity dropped below 95.0%. Inspect optical calibration and upstream contamination."}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
        <button
          type="button"
          onClick={() => setAudioEnabled((prev) => !prev)}
          aria-label={
            audioEnabled ? "Mute hazard audio alert" : "Arm hazard audio alert"
          }
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono-code transition-colors ${
            audioEnabled
              ? "bg-rose-500/20 border-rose-400/50 text-rose-200 hover:bg-rose-500/30"
              : "bg-zinc-900/80 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
          }`}
          title="Toggle audible beep when new E-Waste crosses the tripwire"
        >
          {audioEnabled ? (
            <Volume2 className="w-3.5 h-3.5 text-rose-300" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 text-zinc-400" />
          )}
          <span>{audioEnabled ? "CHIME ARMED" : "CHIME OFF"}</span>
        </button>

        <button
          type="button"
          onClick={() => setDismissedAtCount(eWasteCount)}
          aria-label="Dismiss contamination banner"
          className="p-1.5 rounded-lg bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-700/70 text-zinc-300 hover:text-white transition-colors"
          title="Acknowledge alert"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
