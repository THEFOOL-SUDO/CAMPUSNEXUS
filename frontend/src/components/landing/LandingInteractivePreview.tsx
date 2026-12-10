import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { motion } from "framer-motion";
import { SegmentedControl } from "../ui/Tabs";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

interface DemoScenario {
  id: string;
  label: string;
  triggerBanner: string;
  sessionTitle: string;
  beforeRoom: string;
  slotTime: string;
  afterRoom: string;
  afterNote: string;
  altRooms: { name: string; meta: string; score: number; recommended?: boolean }[];
  checks: string[];
}

const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: "lab_outage",
    label: "CSE Lab 01 Outage",
    triggerBanner: "CSE Lab 01 taken offline for GPU rack maintenance during the 10:30 AM slot.",
    sessionTitle: "Computer Science · CSE-2A",
    beforeRoom: "CSE Lab 01 · 10:30 AM",
    slotTime: "10:30",
    afterRoom: "CS Lab 02 · 10:30 AM",
    afterNote: "Same time slot retained · GPU workstations & Linux matched",
    altRooms: [
      { name: "CS Lab 02", meta: "64 seats · GPU & Linux · Same block", score: 96, recommended: true },
      { name: "AI & DS Lab", meta: "62 seats · Innovation wing", score: 78 },
      { name: "Seminar Hall B", meta: "120 seats · Missing lab workstations", score: 42 },
    ],
    checks: [
      "Capacity satisfied — 64 seats for 58 students",
      "Faculty available — Dr. Aravind is free at 10:30",
      "Zero batch overlap for CSE-2A",
      "Equipment lock matched — Linux Dual-Boot verified",
    ],
  },
  {
    id: "faculty_leave",
    label: "Faculty Leave",
    triggerBanner: "Dr. Aravind Ramanathan marked unavailable on Thursday P2 due to urgent medical leave.",
    sessionTitle: "Operating Systems · CSE-2B",
    beforeRoom: "Room A-102 · Thu 09:20",
    slotTime: "10:30",
    afterRoom: "Room A-102 · Fri 10:30",
    afterNote: "Shifted to open faculty & batch slot with zero idle-gap increase",
    altRooms: [
      { name: "Room A-102 (Fri P3)", meta: "60 seats · Smartboard · Faculty free", score: 98, recommended: true },
      { name: "Room B-204 (Thu P6)", meta: "60 seats · Afternoon slot", score: 81 },
      { name: "Room A-301", meta: "45 seats · Below batch strength (56)", score: 51 },
    ],
    checks: [
      "Capacity satisfied — 60 seats for 56 students",
      "Substitute/slot availability verified",
      "No batch clash across CSE-2B core courses",
      "Workload balance preserved (13h weekly load)",
    ],
  },
  {
    id: "room_closure",
    label: "Block A Closure",
    triggerBanner: "Academic Block A Floor 1 closed for electrical switchgear servicing.",
    sessionTitle: "Computer Networks · IT-3A",
    beforeRoom: "Room A-104 · 10:30 AM",
    slotTime: "10:30",
    afterRoom: "Room B-202 · 10:30 AM",
    afterNote: "Relocated within adjacent Academic Block B at exact period",
    altRooms: [
      { name: "Room B-202", meta: "65 seats · Projector · Block B", score: 94, recommended: true },
      { name: "Room A-205", meta: "60 seats · Floor 2 above", score: 86 },
      { name: "Seminar Hall C", meta: "110 seats · Excess seat slack", score: 63 },
    ],
    checks: [
      "Capacity satisfied — 65 seats for 54 students",
      "Faculty available — Prof. Nithya is free at 10:30",
      "No batch overlap for IT-3A",
      "Audio/Projector requirement verified",
    ],
  },
];

type SimPhase = "idle" | "scanning" | "resolved";

export const LandingInteractivePreview: React.FC = () => {
  const [selectedId, setSelectedId] = useState(DEMO_SCENARIOS[0].id);
  const [phase, setPhase] = useState<SimPhase>("resolved");
  const navigate = useNavigate();
  const prefersReduced = usePrefersReducedMotion();

  const scenario = DEMO_SCENARIOS.find((s) => s.id === selectedId) || DEMO_SCENARIOS[0];

  const runDemoAnimation = () => {
    if (prefersReduced) {
      setPhase("resolved");
      return;
    }
    setPhase("scanning");
  };

  useEffect(() => {
    if (phase !== "scanning") return;
    const t = window.setTimeout(() => setPhase("resolved"), 750);
    return () => window.clearTimeout(t);
  }, [phase]);

  return (
    <section
      id="preview"
      className="relative overflow-hidden bg-gradient-to-b from-[#07231A] via-[#0A2E23] to-[#08241C] text-white py-16 border-y border-[#164A39]"
    >
      {/* Subtle architectural grid background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.2) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.2) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Header Row matching sample.mp4 Dynamic Rescheduling */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#6EE7B7]">
              <span className="h-[2px] w-5 bg-[#2DD4BF]" />
              Dynamic Rescheduling
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-[-0.025em] leading-[1.1]">
              Unexpected Changes.{" "}
              <span className="block text-[#5EEAD4]">Intelligent Solutions.</span>
            </h2>
            <p className="text-xs sm:text-sm text-[#B7D5C7] leading-relaxed">
              When a classroom or laboratory drops offline unexpectedly, CAMPUSNEXUS scans valid alternatives across capacities, faculty availability, and equipment requirements—never touching live DB records during preview.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={runDemoAnimation}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#C8F169] hover:bg-[#B7E94D] text-[#0A2E23] text-xs font-extrabold shadow-lg transition-transform active:scale-[0.98]"
            >
              {phase === "scanning" ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Rescheduling…</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Try Rescheduling Demo</span>
                </>
              )}
            </button>
            {phase === "resolved" && (
              <button
                type="button"
                onClick={() => setPhase("idle")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/20 text-xs font-medium text-[#D1FAE5] hover:bg-white/10"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset View
              </button>
            )}
          </div>
        </div>

        {/* Scenario Selector Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            layoutId="landing-preview-seg"
            value={selectedId}
            onChange={(id) => {
              setSelectedId(id);
              setPhase("resolved");
            }}
            options={DEMO_SCENARIOS.map((s) => ({ id: s.id, label: s.label }))}
            className="!bg-white/10 !border-white/15 [&_button]:text-white/80"
          />
          <span className="px-3 py-1 rounded-full bg-[#124535] border border-[#246E57] text-[11px] font-semibold text-[#99F6E4]">
            Demonstration • Isolated Preview (Zero DB Mutations)
          </span>
        </div>

        {/* Simulator Container Box */}
        <div className="rounded-2xl border border-white/15 bg-[#0C3327]/80 backdrop-blur-md p-5 sm:p-6 shadow-2xl space-y-6">
          {/* Top Trigger Banner */}
          <div className="px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="px-2 py-0.5 rounded bg-[#145C3B] text-[#C8F169] text-[10px] font-bold uppercase tracking-wider">
                Sample Data
              </span>
              <span className="text-[#E2F4EC] font-medium">{scenario.triggerBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate("/rescheduling")}
              className="text-[#C8F169] font-semibold hover:underline inline-flex items-center gap-1"
            >
              Run Real CP-SAT Solver <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Side: BEFORE -> AFTER + Block Slot Matrix */}
            <div className="lg:col-span-7 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-11 gap-3 items-stretch">
                <div className="sm:col-span-5 p-4 rounded-xl bg-white/[0.05] border border-white/12 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#9BCBB7]">Before</div>
                  <div className="text-sm font-bold text-white">{scenario.sessionTitle}</div>
                  <div className="text-xs text-[#A7C4B7] line-through opacity-80">{scenario.beforeRoom}</div>
                  <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FBBF24] pt-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Unavailable / Impacted
                  </div>
                </div>

                <div className="hidden sm:flex sm:col-span-1 items-center justify-center text-[#5EEAD4]">
                  <ArrowRight className="w-5 h-5" />
                </div>

                <div
                  className={`sm:col-span-5 p-4 rounded-xl border transition-all duration-300 space-y-1.5 ${
                    phase === "resolved"
                      ? "bg-[#124B38] border-[#5EEAD4]/50 shadow-[0_0_24px_rgba(94,234,212,0.16)]"
                      : "bg-white/[0.04] border-dashed border-white/20"
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#C8F169]">After</div>
                  <div className="text-sm font-bold text-white">
                    {phase === "resolved" ? scenario.sessionTitle : "Evaluating alternatives…"}
                  </div>
                  <div className="text-xs font-semibold text-[#5EEAD4]">
                    {phase === "resolved" ? scenario.afterRoom : "Scanning capacity & faculty locks"}
                  </div>
                  <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A7F3D0] pt-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#C8F169]" />
                    {phase === "resolved" ? "Rescheduled, zero conflicts" : "Click Try Demo"}
                  </div>
                </div>
              </div>

              {/* Monday Timetable Slot Matrix matching sample.mp4 */}
              <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-white">Campus Slot Matrix • Preview</span>
                  <span className="text-[11px] text-[#9BCBB7]">
                    {phase === "resolved" ? "Updated just now" : "Live matrix"}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2 text-[11px]">
                  <div className="text-[#9BCBB7] font-semibold">Time</div>
                  <div className="text-[#9BCBB7] font-semibold truncate">Original Room</div>
                  <div className="text-[#9BCBB7] font-semibold truncate">Destination</div>
                  <div className="text-[#9BCBB7] font-semibold truncate">Adjacent Hall</div>

                  {/* Row 09:20 */}
                  <div className="py-2 text-[#9BCBB7] tabular-nums">09:20</div>
                  <div className="p-2 rounded-lg bg-white/10 text-white/90 truncate">Maths · Batch C</div>
                  <div className="p-2 rounded-lg border border-dashed border-white/15 text-[#9BCBB7] text-center">Open</div>
                  <div className="p-2 rounded-lg bg-white/10 text-white/90 truncate">Physics · Batch B</div>

                  {/* Row 10:30 (Impacted -> Reassigned) */}
                  <div className="py-2 text-[#C8F169] font-bold tabular-nums">10:30</div>
                  <div className="p-2 rounded-lg bg-[#3A2812]/80 border border-[#FBBF24]/45 text-[#FDE68A] inline-flex items-center gap-1 truncate font-semibold">
                    <Ban className="w-3 h-3 shrink-0" />
                    {phase === "idle" ? scenario.sessionTitle : "Unavailable"}
                  </div>
                  <motion.div
                    layout
                    className={`p-2 rounded-lg font-bold truncate transition-all duration-300 ${
                      phase === "resolved"
                        ? "bg-gradient-to-r from-[#2DD4BF] to-[#5EEAD4] text-[#07231A] shadow-md"
                        : "border border-dashed border-white/15 text-[#9BCBB7] text-center font-normal"
                    }`}
                  >
                    {phase === "resolved" ? scenario.afterRoom.split("·")[0].trim() : "Open Slot"}
                  </motion.div>
                  <div className="p-2 rounded-lg bg-white/10 text-white/90 truncate">VLSI · Batch D</div>

                  {/* Row 13:00 */}
                  <div className="py-2 text-[#9BCBB7] tabular-nums">13:00</div>
                  <div className="p-2 rounded-lg border border-dashed border-white/15 text-[#9BCBB7] text-center">Open</div>
                  <div className="p-2 rounded-lg bg-white/10 text-white/90 truncate">Stats · Batch B</div>
                  <div className="p-2 rounded-lg bg-white/10 text-white/90 truncate">Networks · C</div>
                </div>
              </div>
            </div>

            {/* Right Side: Ranked Alternatives + Sequential Validation Checkmarks */}
            <div className="lg:col-span-5 space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Sparkles className="w-4 h-4 text-[#C8F169]" />
                  Alternative Room Recommendations
                </div>
                {scenario.altRooms.map((alt, idx) => (
                  <div
                    key={alt.name}
                    className={`p-3 rounded-xl border transition-all ${
                      idx === 0 && phase === "resolved"
                        ? "bg-[#124B38] border-[#5EEAD4]/55"
                        : "bg-white/[0.04] border-white/12"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-white/15 text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-white truncate">{alt.name}</span>
                        {alt.recommended && (
                          <span className="px-2 py-0.5 rounded-full bg-[#C8F169] text-[#07231A] text-[9px] font-extrabold uppercase">
                            Recommended
                          </span>
                        )}
                      </div>
                      <span className="font-bold text-[#5EEAD4] tabular-nums shrink-0">{alt.score}%</span>
                    </div>
                    <div className="text-[11px] text-[#A7C4B7] mt-1 pl-7">{alt.meta}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-white">Conflict Validation Status</div>
                <div className="space-y-1.5">
                  {scenario.checks.map((chk, idx) => (
                    <motion.div
                      key={chk}
                      initial={false}
                      animate={{ opacity: phase === "resolved" ? 1 : 0.45 }}
                      transition={{ delay: phase === "resolved" && !prefersReduced ? idx * 0.08 : 0 }}
                      className="flex items-center gap-2 text-xs text-[#D1FAE5]"
                    >
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          phase === "resolved" ? "text-[#5EEAD4]" : "text-white/30"
                        }`}
                      />
                      <span>{chk}</span>
                    </motion.div>
                  ))}
                </div>
              </div>

              {phase === "resolved" && (
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#1C9564] to-[#2DD4BF] text-[#06241B] text-xs font-bold flex items-center justify-between gap-2">
                  <div>
                    <div>Rescheduled without conflicts</div>
                    <div className="text-[11px] font-medium opacity-90">{scenario.afterNote}</div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
