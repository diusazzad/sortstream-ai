import React, { useState, useEffect, useCallback } from "react";
import Navbar from "./components/Navbar";
import TelemetryCards from "./components/TelemetryCards";
import ContaminationAlertBanner from "./components/ContaminationAlertBanner";
import VideoFeed from "./components/VideoFeed";
import MaterialBreakdown from "./components/MaterialBreakdown";
import WarmCalculatorModal from "./components/WarmCalculatorModal";
import FrameInspectorModal from "./components/FrameInspectorModal";
import WelcomeGuideModal from "./components/WelcomeGuideModal";
import FeatureTourOverlay from "./components/FeatureTourOverlay";
import { Shield, Sparkles, ExternalLink, ScanSearch, Play } from "lucide-react";

const WELCOME_STORAGE_KEY = "sortstream_welcome_seen_v1";

export default function App() {
  const [telemetry, setTelemetry] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isFeedPlaying, setIsFeedPlaying] = useState(true);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isWelcomeOpen, setIsWelcomeOpen] = useState(() => {
    try {
      return window.localStorage.getItem(WELCOME_STORAGE_KEY) !== "1";
    } catch {
      return true;
    }
  });

  const dismissWelcome = () => {
    setIsWelcomeOpen(false);
    try {
      window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      // Ignore storage restrictions
    }
  };

  const handleTourFeatureTrigger = (featureId) => {
    setIsTourOpen(false);
    if (featureId === "inspect") {
      setIsInspectorOpen(true);
    } else if (featureId === "calculator") {
      setIsCalculatorOpen(true);
    }
  };

  const fetchTelemetry = useCallback(async () => {
    try {
      const res = await fetch("/api/stream/telemetry");
      if (res.ok) {
        const data = await res.json();
        setTelemetry(data);
        setIsConnected(true);
      } else {
        setIsConnected(false);
      }
    } catch (err) {
      setIsConnected(false);
    }
  }, []);

  useEffect(() => {
    fetchTelemetry();
  }, [fetchTelemetry]);

  useEffect(() => {
    // Pause background telemetry polling when stream is paused or inspector is open
    if (!isFeedPlaying || isInspectorOpen) return undefined;
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 1000);
    return () => clearInterval(interval);
  }, [isFeedPlaying, isInspectorOpen, fetchTelemetry]);

  const handleReset = async () => {
    try {
      await fetch("/api/stream/reset", { method: "POST" });
      await fetchTelemetry();
    } catch (err) {
      console.error("Failed to reset stream:", err);
    }
  };

  return (
    <div className="min-h-screen bg-[#090a0f] text-zinc-100 flex flex-col">
      <Navbar
        isConnected={isConnected}
        isFeedPlaying={isFeedPlaying}
        onOpenCalculator={() => setIsCalculatorOpen(true)}
        onOpenInspector={() => setIsInspectorOpen(true)}
        onOpenGuide={() => setIsWelcomeOpen(true)}
        onStartTour={() => {
          dismissWelcome();
          setIsTourOpen(true);
        }}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Contamination / E-Waste Hazard Alert Banner */}
        <ContaminationAlertBanner telemetry={telemetry} />

        {/* Top Strip: Real-time Telemetry Metrics */}
        <TelemetryCards telemetry={telemetry} />

        {/* Center Grid: Live Video Feed (Left) & Material Breakdown (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 flex flex-col">
            <VideoFeed
              isPlaying={isFeedPlaying}
              onTogglePlay={() => setIsFeedPlaying((prev) => !prev)}
              onReset={handleReset}
              onOpenInspector={() => setIsInspectorOpen(true)}
            />
          </div>
          <div className="lg:col-span-5 flex flex-col">
            <MaterialBreakdown telemetry={telemetry} />
          </div>
        </div>

        {/* Bottom Banner: Hackathon & Architecture Overview */}
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-5 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                Arbiter Hacks V1 • Theme Track: Rethinking Waste
              </h2>
              <p className="text-xs text-zinc-300 mt-0.5">
                SortStream AI directly addresses MRF conveyor contamination and
                quantifies life-cycle carbon reductions using EPA WARM v16.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-end">
            <a
              href="https://youtu.be/yAsrZc-iJMo"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs font-semibold text-rose-200 border border-rose-500/35 transition-colors"
            >
              <Play className="w-3.5 h-3.5 text-rose-400" />
              <span>Watch 82s Demo</span>
            </a>

            <a
              href="https://github.com/diusazzad/sortstream-ai"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-200 border border-zinc-700 transition-colors"
            >
              <span>GitHub Repository</span>
              <ExternalLink className="w-3.5 h-3.5 text-zinc-300" />
            </a>

            <button
              onClick={() => setIsInspectorOpen(true)}
              aria-label="Launch Frame Diagnostic Inspector"
              className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-xs font-bold text-sky-200 border border-sky-500/40 transition-colors"
            >
              <ScanSearch className="w-3.5 h-3.5 text-sky-400" />
              <span>Inspect Frame</span>
            </button>

            <button
              onClick={() => setIsCalculatorOpen(true)}
              aria-label="Launch Interactive EPA WARM Calculator"
              className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-xs font-bold text-zinc-950 shadow-lg shadow-emerald-500/25 transition-colors focus:ring-2 focus:ring-emerald-400"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Launch Calculator</span>
            </button>
          </div>
        </div>
      </main>

      {/* Accessible Footer with High Contrast */}
      <footer className="border-t border-zinc-900 bg-[#07080c] py-4 text-center text-xs text-zinc-300 font-mono-code">
        SortStream AI • Industrial Conveyor Sorting & EPA WARM v16 Accounting
        Engine • Arbiter Hacks V1
      </footer>

      {/* Interactive Modals & Onboarding Tour */}
      <WelcomeGuideModal
        isOpen={isWelcomeOpen}
        onClose={dismissWelcome}
        onStartTour={() => {
          dismissWelcome();
          setIsTourOpen(true);
        }}
        onOpenInspector={() => {
          dismissWelcome();
          setIsInspectorOpen(true);
        }}
      />
      <FeatureTourOverlay
        isOpen={isTourOpen}
        onClose={() => setIsTourOpen(false)}
        onTriggerFeature={handleTourFeatureTrigger}
      />
      <WarmCalculatorModal
        isOpen={isCalculatorOpen}
        onClose={() => setIsCalculatorOpen(false)}
      />
      <FrameInspectorModal
        isOpen={isInspectorOpen}
        onClose={() => setIsInspectorOpen(false)}
      />
    </div>
  );
}
