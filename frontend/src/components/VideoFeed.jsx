import React, { useState } from "react";
import {
  Camera,
  RotateCcw,
  Play,
  Pause,
  Video,
  Crosshair,
  ScanSearch,
} from "lucide-react";

export default function VideoFeed({
  isPlaying: controlledPlaying,
  onTogglePlay,
  onReset,
  onOpenInspector,
}) {
  const [uncontrolledPlaying, setUncontrolledPlaying] = useState(true);
  const isPlaying =
    typeof controlledPlaying === "boolean"
      ? controlledPlaying
      : uncontrolledPlaying;
  const [streamKey, setStreamKey] = useState(Date.now());
  const [streamLoaded, setStreamLoaded] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const handleTogglePlay = () => {
    const nextState = !isPlaying;
    if (onTogglePlay) {
      onTogglePlay();
    } else {
      setUncontrolledPlaying(nextState);
    }
    if (nextState) {
      setStreamLoaded(false);
      setStreamKey(Date.now());
    }
  };

  const handleSnapshot = () => {
    const link = document.createElement("a");
    link.href = `/api/stream/snapshot?t=${Date.now()}`;
    link.download = `sortstream-conveyor-snapshot-${Date.now()}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleResetClick = async () => {
    if (
      window.confirm(
        "Are you sure you want to reset current conveyor session counters?",
      )
    ) {
      setIsResetting(true);
      setStreamLoaded(false);
      await onReset();
      setStreamKey(Date.now());
      setIsResetting(false);
    }
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 shadow-2xl overflow-hidden flex flex-col">
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center justify-between bg-zinc-900/50">
        <div className="flex items-center space-x-2">
          <div className="p-1 rounded bg-emerald-500/10 border border-emerald-500/30">
            <Video className="w-4 h-4 text-emerald-400" />
          </div>
          <span className="font-semibold text-sm text-zinc-100 flex flex-wrap items-center gap-2">
            CONVEYOR FEED 01
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-emerald-400 font-mono-code">
              15 FPS • MJPEG
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 font-mono-code">
              CONVEYOR SIMULATOR
            </span>
          </span>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={handleTogglePlay}
            aria-label={isPlaying ? "Pause video feed" : "Resume video feed"}
            className={`p-1.5 rounded-lg border text-xs transition-colors flex items-center gap-1.5 px-2.5 font-medium ${
              isPlaying
                ? "bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20"
                : "bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20"
            }`}
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{isPlaying ? "PAUSE" : "RESUME"}</span>
          </button>

          {onOpenInspector && (
            <button
              type="button"
              data-tour="inspect"
              onClick={onOpenInspector}
              aria-label="Inspect frame or upload waste photo"
              className="p-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 transition-colors flex items-center gap-1.5 px-2.5 text-xs font-medium"
              title="Inspect live frame or upload custom image"
            >
              <ScanSearch className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">INSPECT</span>
            </button>
          )}

          <button
            type="button"
            data-tour="snapshot"
            onClick={handleSnapshot}
            aria-label="Download diagnostic snapshot"
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition-colors flex items-center gap-1.5 px-2.5 text-xs font-medium"
            title="Download full-resolution diagnostic snapshot"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">SNAPSHOT</span>
          </button>

          <button
            onClick={handleResetClick}
            disabled={isResetting}
            aria-label="Reset conveyor session telemetry"
            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 transition-colors flex items-center gap-1.5 px-2.5 text-xs font-medium"
            title="Reset telemetry and ByteTrack IDs"
          >
            <RotateCcw
              className={`w-3.5 h-3.5 ${isResetting ? "animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">RESET</span>
          </button>
        </div>
      </div>

      {/* Main Video Viewport */}
      <div
        data-tour="conveyor"
        className="relative aspect-[4/3] w-full bg-zinc-950 flex items-center justify-center overflow-hidden group"
      >
        {isPlaying ? (
          <>
            {!streamLoaded && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/95 text-center p-6 z-10">
                <div className="w-8 h-8 rounded-full border-2 border-emerald-400/30 border-t-emerald-400 animate-spin mb-3" />
                <p className="text-sm font-medium text-zinc-200">
                  Connecting 15 FPS Conveyor Stream...
                </p>
                <p className="text-xs text-zinc-400 mt-1 max-w-xs">
                  On Render Free Tier cold start, initial container spin-up takes ~30–45s.
                </p>
              </div>
            )}
            <img
              key={streamKey}
              src={`/api/stream/feed?t=${streamKey}`}
              alt="SortStream AI Conveyor Stream with live ByteTrack object detection and tripwire crossing counters"
              width="640"
              height="480"
              className="w-full h-full object-contain select-none"
              onLoad={() => setStreamLoaded(true)}
              onError={() => {
                setStreamLoaded(false);
                // Retry on connection transient
                setTimeout(() => setStreamKey(Date.now()), 2000);
              }}
            />
          </>
        ) : (
          <div className="text-center p-8 text-zinc-400">
            <Pause className="w-12 h-12 mx-auto mb-3 text-zinc-500" />
            <p className="text-sm font-medium text-zinc-300">Stream Paused</p>
            <p className="text-xs text-zinc-400 mt-1">
              Click RESUME to continue live conveyor inspection
            </p>
          </div>
        )}

        {/* Live Tracking Crosshair Overlay */}
        <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-black/70 backdrop-blur-md border border-zinc-700/60 text-[11px] font-mono-code text-zinc-200 flex items-center space-x-2">
          <Crosshair
            className={`w-3.5 h-3.5 ${
              isPlaying
                ? "text-emerald-400 animate-spin"
                : "text-amber-400"
            }`}
            style={isPlaying ? { animationDuration: "8s" } : undefined}
          />
          <span>
            {isPlaying
              ? "VIRTUAL TRIPWIRE ACTIVE: Y=240px"
              : "VIRTUAL TRIPWIRE PAUSED"}
          </span>
        </div>

        <div className="absolute bottom-3 right-3 px-2 py-0.5 rounded bg-black/60 text-[10px] font-mono-code text-zinc-300">
          640x480 • IEEE 754 ACCUMULATOR
        </div>
      </div>

      {/* Footer Info Strip with Accessible High-Contrast Colors */}
      <div className="p-3 bg-zinc-900/60 border-t border-zinc-800/80 text-xs text-zinc-300 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span className="text-zinc-300">
            ByteTrack Kalman Filter: Multi-Object IoU + Centroid
            Re-identification
          </span>
        </span>
        <span className="font-mono-code text-emerald-400 font-medium">
          EPA FORMULA: ΔE = M · (EF_L − EF_R)
        </span>
      </div>
    </div>
  );
}
