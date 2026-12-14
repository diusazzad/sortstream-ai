import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  X,
  Compass,
  ChevronRight,
  ChevronLeft,
  Layers,
  MapPin,
} from "lucide-react";

const TOUR_ITEMS = [
  {
    id: "telemetry",
    number: 1,
    tag: "LIVE KPIs",
    title: "Real-Time EPA WARM Telemetry",
    direction:
      "Tracks net avoided kg CO2e, sorted units/min, saved kWh & sorting purity live.",
    color: "#34d399", // emerald-400
    badgeCls: "bg-emerald-500/20 border-emerald-400 text-emerald-200",
    preferSide: "bottom",
    dx: -330,
  },
  {
    id: "conveyor",
    number: 2,
    tag: "TRIPWIRE FEED",
    title: "15 FPS ByteTrack Conveyor & Y=240 Line",
    direction:
      "Each waste object keeps a persistent ID and counts ONCE when crossing the green line.",
    color: "#2dd4bf", // teal-400
    badgeCls: "bg-teal-500/20 border-teal-400 text-teal-200",
    preferSide: "right",
    dy: 170,
  },
  {
    id: "inspect",
    number: 3,
    tag: "UPLOAD / INSPECT",
    title: "Upload Photo & Frame Diagnostic Inspector",
    direction:
      "Click here to upload a waste photo or inspect a live conveyor frame with bounding boxes.",
    color: "#38bdf8", // sky-400
    badgeCls: "bg-sky-500/20 border-sky-400 text-sky-200",
    preferSide: "bottom",
    dx: -165,
    dy: 16,
  },
  {
    id: "snapshot",
    number: 4,
    tag: "SNAPSHOT",
    title: "Instant Annotated JPEG Snapshot",
    direction:
      "Click SNAPSHOT anytime to download the annotated conveyor frame, or PAUSE / RESET stream.",
    color: "#fbbf24", // amber-400
    badgeCls: "bg-amber-500/20 border-amber-400 text-amber-200",
    preferSide: "bottom",
    dx: 120,
    dy: 46,
  },
  {
    id: "export",
    number: 5,
    tag: "CSV / JSON EXPORT",
    title: "1-Click ESG Carbon Audit Export",
    direction:
      "Download timestamped per-item EPA WARM carbon & hazard logs in CSV or JSON.",
    color: "#818cf8", // indigo-400
    badgeCls: "bg-indigo-500/20 border-indigo-400 text-indigo-200",
    preferSide: "left",
    dy: 10,
  },
  {
    id: "calculator",
    number: 6,
    tag: "WARM CALCULATOR",
    title: "Interactive EPA WARM v16 Calculator",
    direction:
      "Click to test custom item counts/masses and convert carbon savings into miles avoided.",
    color: "#f59e0b", // amber-500
    badgeCls: "bg-amber-500/20 border-amber-400 text-amber-200",
    preferSide: "bottom",
    dx: 40,
    dy: 22,
  },
];

function computeCalloutPosition(item, vpW, vpH) {
  const { rect, preferSide, dx = 0, dy = 0 } = item;
  const cardW = 244;
  const cardH = 88;
  const pad = 14;

  let x = rect.left + rect.width / 2 - cardW / 2 + dx;
  let y = rect.bottom + 14 + dy;
  let anchorToX = rect.left + rect.width / 2;
  let anchorToY = rect.bottom;

  if (preferSide === "top") {
    y = rect.top - cardH - 18 + dy;
    anchorToX = rect.left + rect.width / 2;
    anchorToY = rect.top;
  } else if (preferSide === "right") {
    x = rect.right + 18 + dx;
    y = rect.top + dy;
    anchorToX = rect.right;
    anchorToY = rect.top + Math.min(200, Math.max(40, dy + 40));
  } else if (preferSide === "left") {
    x = rect.left - cardW - 18 + dx;
    y = rect.top - 8 + dy;
    anchorToX = rect.left;
    anchorToY = rect.top + rect.height / 2;
  }

  if (x + cardW > vpW - pad) {
    x = vpW - cardW - pad;
  }
  if (x < pad) {
    x = pad;
  }
  if (y < 14) {
    y = Math.min(vpH - cardH - 76, rect.bottom + 16);
    anchorToY = rect.bottom;
  }
  if (y + cardH > vpH - 76) {
    y = Math.max(14, rect.top - cardH - 16);
    anchorToY = rect.top;
  }

  return {
    x,
    y,
    cardW,
    cardH,
    anchorFromX: Math.max(x, Math.min(x + cardW, anchorToX)),
    anchorFromY: Math.max(y, Math.min(y + cardH, anchorToY)),
    anchorToX,
    anchorToY,
  };
}

/**
 * Game-style interactive HUD overlay mapping key UI features directly over the live console.
 * Supports "All Callouts Map" (full-screen directional map) and "Step-by-Step" spotlight modes.
 */
export default function FeatureTourOverlay({
  isOpen,
  onClose,
  onTriggerFeature,
}) {
  const [mode, setMode] = useState("all"); // "all" | "step"
  const [stepIdx, setStepIdx] = useState(0);
  const [targets, setTargets] = useState([]);
  const [vp, setVp] = useState({ w: 1280, h: 720 });
  const closeBtnRef = useRef(null);

  const measureTargets = useCallback(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    setVp({ w, h });
    const measured = TOUR_ITEMS.map((item) => {
      const el = document.querySelector(`[data-tour="${item.id}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      return {
        ...item,
        rect: {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
      };
    }).filter(Boolean);
    setTargets(measured);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    measureTargets();
    const t = setTimeout(measureTargets, 120);
    window.addEventListener("resize", measureTargets);
    window.addEventListener("scroll", measureTargets, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", measureTargets);
      window.removeEventListener("scroll", measureTargets, true);
    };
  }, [isOpen, measureTargets]);

  useEffect(() => {
    if (!isOpen) return;
    closeBtnRef.current?.focus();

    const onKey = (e) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        setMode("step");
        setStepIdx((prev) => (prev + 1) % TOUR_ITEMS.length);
      } else if (e.key === "ArrowLeft") {
        setMode("step");
        setStepIdx((prev) => (prev - 1 + TOUR_ITEMS.length) % TOUR_ITEMS.length);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || mode !== "step") return;
    const current = TOUR_ITEMS[stepIdx];
    const el = document.querySelector(`[data-tour="${current.id}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      const t = setTimeout(measureTargets, 260);
      return () => clearTimeout(t);
    }
  }, [isOpen, mode, stepIdx, measureTargets]);

  if (!isOpen) return null;

  const isWideDesktop = vp.w >= 960;
  const visibleTargets =
    mode === "step"
      ? targets.filter((t) => t.id === TOUR_ITEMS[stepIdx]?.id)
      : targets;

  // Separate desktop callout boxes cleanly without hiding target buttons
  const positioned = [];
  if (isWideDesktop) {
    visibleTargets.forEach((t) => {
      const pos = computeCalloutPosition(t, vp.w, vp.h);
      for (const prev of positioned) {
        const horizOverlap =
          pos.x < prev.x + prev.cardW + 10 && pos.x + pos.cardW + 10 > prev.x;
        const vertOverlap =
          pos.y < prev.y + prev.cardH + 10 && pos.y + pos.cardH + 10 > prev.y;
        if (horizOverlap && vertOverlap) {
          pos.y = Math.min(vp.h - pos.cardH - 76, prev.y + prev.cardH + 14);
          pos.anchorFromY = Math.max(pos.y, Math.min(pos.y + pos.cardH, pos.anchorToY));
        }
      }
      positioned.push({ ...t, ...pos });
    });
  }

  const activeStep = TOUR_ITEMS[stepIdx];

  return (
    <div
      role="region"
      aria-label="Interactive UI Feature Map"
      className="fixed inset-0 z-50 pointer-events-auto select-none"
    >
      {/* Dimmed Backdrop */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-[#05070c]/60 backdrop-blur-[1px]"
      />

      {/* Bottom Floating HUD Command Dock (keeps top Navbar 100% clear) */}
      <div className="fixed bottom-4 inset-x-0 z-30 mx-auto max-w-3xl px-4 pointer-events-none">
        <div className="pointer-events-auto rounded-xl border border-emerald-500/50 bg-[#0b0f18]/95 shadow-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Compass className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-bold text-white tracking-wide">
              OPERATIONS CONSOLE FEATURE MAP
            </span>
            <span className="hidden sm:inline-block text-[10px] font-mono-code px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              {mode === "all"
                ? `${targets.length} MARKED ZONES`
                : `STEP ${stepIdx + 1} / ${TOUR_ITEMS.length}`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode(mode === "all" ? "step" : "all")}
              className="px-2.5 py-1 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-[11px] font-medium text-zinc-200 flex items-center gap-1 transition-colors"
            >
              {mode === "all" ? (
                <>
                  <MapPin className="w-3 h-3 text-sky-400" />
                  <span>Step 1-by-1</span>
                </>
              ) : (
                <>
                  <Layers className="w-3 h-3 text-emerald-400" />
                  <span>Mark All Features</span>
                </>
              )}
            </button>

            {mode === "step" && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setStepIdx(
                      (prev) => (prev - 1 + TOUR_ITEMS.length) % TOUR_ITEMS.length,
                    )
                  }
                  aria-label="Previous feature"
                  className="p-1 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStepIdx((prev) => (prev + 1) % TOUR_ITEMS.length)
                  }
                  aria-label="Next feature"
                  className="p-1 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 text-[11px] font-bold flex items-center gap-1 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Exit Map</span>
            </button>
          </div>
        </div>
      </div>

      {/* Highlight Target Reticles + SVG Directional Leader Arrows */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none z-10"
        aria-hidden="true"
      >
        <defs>
          {visibleTargets.map((t) => (
            <marker
              key={`mk-${t.id}`}
              id={`tour-arrow-${t.id}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={t.color} />
            </marker>
          ))}
        </defs>

        {isWideDesktop &&
          positioned.map((t) => (
            <line
              key={`line-${t.id}`}
              x1={t.anchorFromX}
              y1={t.anchorFromY}
              x2={t.anchorToX}
              y2={t.anchorToY}
              stroke={t.color}
              strokeWidth="2"
              strokeDasharray="5 4"
              markerEnd={`url(#tour-arrow-${t.id})`}
              opacity="0.95"
            />
          ))}
      </svg>

      {/* Bounding Reticle Boxes over Real DOM Elements */}
      {visibleTargets.map((t) => (
        <div
          key={`rect-${t.id}`}
          style={{
            left: `${t.rect.left - 4}px`,
            top: `${t.rect.top - 4}px`,
            width: `${t.rect.width + 8}px`,
            height: `${t.rect.height + 8}px`,
            borderColor: t.color,
            boxShadow: `0 0 0 2px rgba(9,10,15,0.6), 0 0 18px ${t.color}55`,
          }}
          className="fixed z-10 rounded-xl border-2 border-dashed pointer-events-none transition-all motion-reduce:transition-none"
        >
          <span
            style={{ backgroundColor: t.color }}
            className="absolute -top-3 -left-3 h-6 min-w-[24px] px-1.5 rounded-full text-zinc-950 font-extrabold text-[11px] font-mono-code flex items-center justify-center shadow-lg"
          >
            {t.number}
          </span>
        </div>
      ))}

      {/* Desktop Directional Callout Cards */}
      {isWideDesktop &&
        positioned.map((t) => {
          const canJump = t.id === "inspect" || t.id === "calculator";
          return (
            <div
              key={`card-${t.id}`}
              style={{
                left: `${t.x}px`,
                top: `${t.y}px`,
                width: `${t.cardW}px`,
              }}
              className="fixed z-20 rounded-xl border border-zinc-700/90 bg-[#0b0f18]/95 backdrop-blur-md p-2.5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span
                  className={`text-[10px] font-mono-code font-bold px-1.5 py-0.5 rounded border ${t.badgeCls}`}
                >
                  #{t.number} • {t.tag}
                </span>
                {canJump && (
                  <button
                    type="button"
                    onClick={() => onTriggerFeature(t.id)}
                    className="text-[10px] font-bold text-emerald-300 hover:text-emerald-200 underline"
                  >
                    Try Now →
                  </button>
                )}
              </div>
              <p className="text-[11px] font-semibold text-white leading-snug">
                {t.title}
              </p>
              <p className="text-[10px] text-zinc-300 mt-0.5 leading-snug">
                {t.direction}
              </p>
            </div>
          );
        })}

      {/* Mobile / Narrow Viewport Compact Legend Strip */}
      {!isWideDesktop && (
        <div className="fixed bottom-20 inset-x-3 z-20 max-h-[38dvh] overflow-y-auto rounded-xl border border-zinc-700 bg-[#0b0f18]/95 p-3 space-y-2 shadow-2xl">
          {(mode === "step" ? [activeStep] : TOUR_ITEMS).map((item) => (
            <div
              key={`mob-${item.id}`}
              className="flex items-start justify-between gap-2 text-xs border-b border-zinc-800/70 pb-1.5 last:border-b-0 last:pb-0"
            >
              <div>
                <span className="font-mono-code font-bold text-emerald-300 mr-1.5">
                  #{item.number} {item.tag}:
                </span>
                <span className="text-zinc-200">{item.direction}</span>
              </div>
              {(item.id === "inspect" || item.id === "calculator") && (
                <button
                  type="button"
                  onClick={() => onTriggerFeature(item.id)}
                  className="shrink-0 text-[11px] font-bold text-sky-300 underline"
                >
                  Open
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
