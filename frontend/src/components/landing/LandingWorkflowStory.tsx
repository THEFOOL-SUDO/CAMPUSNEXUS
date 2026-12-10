import React, { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  FileSpreadsheet,
  Map,
  ShieldCheck,
} from "lucide-react";
import { AnimatePresence, motion, MotionValue, useScroll, useTransform } from "framer-motion";
import { Button } from "../ui/Button";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

const MANIFESTO =
  "Engineered so every RMKCET timetable solves conflict-free, adapts to sudden room or faculty outages gracefully, and surfaces live utilization clearly in 3D.";

const STAGES = [
  {
    id: "01",
    title: "Ingest & Isolate Workspaces",
    subtitle: "Strict Referential Validation",
    body: "Separate synthetic Demo evaluations from real institutional datasets at the DB, API, and UI layers. Validate rooms, labs, equipment, batches, and faculty availability with dry-run previews and atomic rollback.",
    icon: FileSpreadsheet,
    route: "/imports",
    cta: "Launch Import Wizard",
    highlights: ["Formula-injection safe parser", "409 Conflict delete protection", "Row-level error CSV download"],
    previewTitle: "Multi-Sheet Import Gate",
    previewItems: [
      { k: "Rooms & Labs.xlsx", v: "30 validated", tone: "ok" },
      { k: "Faculty_Load.xlsx", v: "42 mapped", tone: "ok" },
      { k: "FK & Capacity Check", v: "0 blocking errors", tone: "ok" },
    ],
  },
  {
    id: "02",
    title: "Solve with OR-Tools CP-SAT",
    subtitle: "Hard Constraints Never Yield",
    body: "Dispatch heavy constraint solves asynchronously via Redis & Celery while SQLite retains job history. Soft preferences optimize idle gaps and seat fit without ever violating hard overlap or equipment locks.",
    icon: Cpu,
    route: "/scheduler",
    cta: "Open CP-SAT Studio",
    highlights: ["9 Hard Constraints locked", "Redis + Celery SQLite job queue", "Honest OPTIMAL / FEASIBLE status"],
    previewTitle: "Optimization Kernel Pipeline",
    previewItems: [
      { k: "Hard Violations", v: "0 detected", tone: "ok" },
      { k: "Soft Score Balance", v: "96.8% balanced", tone: "accent" },
      { k: "Worker Execution", v: "QUEUED → VALIDATING", tone: "ok" },
    ],
  },
  {
    id: "03",
    title: "Verify & Inspect in 3D Twin",
    subtitle: "Live Spatial & Constraint Audit",
    body: "An independent Python validator checks completeness before any version activates. Inspect building & floor cutaway occupancy in 3D or switch seamlessly to 2D blueprints.",
    icon: Map,
    route: "/digital-twin",
    cta: "Explore 3D Digital Twin",
    highlights: ["Independent post-solve verifier", "Floor cutaway 3D WebGL view", "Instant 2D blueprint fallback"],
    previewTitle: "RMKCET-Inspired Spatial Twin",
    previewItems: [
      { k: "Academic Block A", v: "Occupied / Live", tone: "ok" },
      { k: "CSE Lab Complex", v: "Equipment Ready", tone: "accent" },
      { k: "Geometry Provenance", v: "Estimated & Editable", tone: "warn" },
    ],
  },
  {
    id: "04",
    title: "Recover Disruptions & Roll Back",
    subtitle: "Zero-Downtime Operations",
    body: "When an emergency outage hits, preserve unaffected sessions, find minimum-change replacements, compare side-by-side Version Diffs, score Resilience, and roll back any version anytime.",
    icon: ShieldCheck,
    route: "/rescheduling",
    cta: "Open Emergency Reschedule",
    highlights: ["Minimum-disruption CP-SAT", "Side-by-side Version Diff", "One-click atomic rollback"],
    previewTitle: "Resilience & Recovery Ledger",
    previewItems: [
      { k: "Preserved Continuity", v: "98.5% intact", tone: "ok" },
      { k: "Active Version Guard", v: "Failed runs blocked", tone: "ok" },
      { k: "Immutable Audit Log", v: "Signed & timestamped", tone: "accent" },
    ],
  },
];

const ScrubWord: React.FC<{
  word: string;
  progress: MotionValue<number>;
  range: [number, number];
  reduced: boolean;
}> = ({ word, progress, range, reduced }) => {
  const opacity = useTransform(progress, range, [0.22, 1]);
  return (
    <motion.span
      style={reduced ? undefined : { opacity }}
      className="inline-block mr-[0.28em] text-[#111E18] dark:text-[#F0F5F1]"
    >
      {word}
    </motion.span>
  );
};

export const LandingWorkflowStory: React.FC = () => {
  const manifestoRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const prefersReduced = usePrefersReducedMotion();
  const navigate = useNavigate();

  const { scrollYProgress: manifestoProgress } = useScroll({
    target: manifestoRef,
    offset: ["start 0.85", "end 0.55"],
  });

  const { scrollYProgress: spineProgress } = useScroll({
    target: timelineRef,
    offset: ["start 0.75", "end 0.45"],
  });

  const words = MANIFESTO.split(" ");
  const activeStage = STAGES[activeStageIdx];
  const ActiveIcon = activeStage.icon;

  return (
    <section
      aria-label="Scroll-driven architectural workflow"
      className="relative border-y border-[#DCE4DE] dark:border-[#24332A] bg-white dark:bg-[#121B16] transition-colors"
    >
      {/* Part 1: Scroll-Scrubbed Manifesto Reveal */}
      <div ref={manifestoRef} className="max-w-5xl mx-auto px-4 sm:px-6 pt-16 pb-10">
        <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#145C3B] dark:text-[#45B982] mb-4">
          <Database className="w-3.5 h-3.5" /> Architectural Philosophy
        </div>
        <p className="text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] leading-[1.24]">
          {words.map((word, idx) => {
            const start = idx / words.length;
            const end = Math.min(1, start + 1 / words.length);
            return (
              <ScrubWord
                key={`${word}-${idx}`}
                word={word}
                progress={manifestoProgress}
                range={[start, end]}
                reduced={prefersReduced}
              />
            );
          })}
        </p>
      </div>

      {/* Part 2: Sticky Scroll How-It-Works Walkthrough with SVG pathLength Spine */}
      <div
        ref={timelineRef}
        className="max-w-7xl mx-auto px-4 sm:px-6 pb-16 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
      >
        {/* Left Vertical Timeline with Scroll-Drawn SVG Line */}
        <div className="lg:col-span-6 relative pl-8 sm:pl-10 space-y-5">
          {/* Background vertical track & scroll-drawn pathLength line */}
          <div className="absolute left-3 sm:left-4 top-3 bottom-3 w-[3px] rounded-full bg-[#E3ECE6] dark:bg-[#23332A]">
            <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 4 100">
              <motion.path
                d="M 2 0 L 2 100"
                stroke={prefersReduced ? "#1C9564" : "#1C9564"}
                strokeWidth="3"
                strokeLinecap="round"
                fill="none"
                style={prefersReduced ? undefined : { pathLength: spineProgress }}
                pathLength={prefersReduced ? 1 : undefined}
              />
            </svg>
          </div>

          {STAGES.map((stage, idx) => {
            const Icon = stage.icon;
            const selected = activeStageIdx === idx;
            return (
              <motion.div
                key={stage.id}
                onViewportEnter={() => setActiveStageIdx(idx)}
                viewport={{ amount: 0.6 }}
              >
                <button
                  type="button"
                  onClick={() => setActiveStageIdx(idx)}
                  onMouseEnter={() => setActiveStageIdx(idx)}
                  className={`relative w-full text-left p-5 rounded-2xl border transition-all duration-200 ${
                    selected
                      ? "bg-[#F4FAF6] dark:bg-[#192820] border-[#1C9564] dark:border-[#45B982] shadow-md"
                      : "bg-white dark:bg-[#17211B] border-[#E3E9E3] dark:border-[#2A3A30] hover:border-[#A7CFC0]"
                  }`}
                >
                  {/* Node marker on spline */}
                  <span
                    className={`absolute -left-[33px] sm:-left-[37px] top-6 w-4 h-4 rounded-full border-2 transition-colors ${
                      selected
                        ? "bg-[#C8F169] border-[#145C3B] scale-110"
                        : "bg-white dark:bg-[#17211B] border-[#9EC3B0] dark:border-[#2A3A30]"
                    }`}
                  />

                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#145C3B] dark:text-[#45B982]">
                      <Icon className="w-3.5 h-3.5" /> Step {stage.id} • {stage.subtitle}
                    </span>
                    <span className="text-[11px] font-bold tabular-nums text-[#68756C] dark:text-[#A0B0A5]">
                      {selected ? "Active" : "Inspect"}
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-[#111E18] dark:text-[#F0F5F1] mt-1.5">
                    {stage.title}
                  </h3>
                  <p className="text-xs text-[#586962] dark:text-[#A0B0A5] mt-1.5 leading-relaxed">
                    {stage.body}
                  </p>
                </button>
              </motion.div>
            );
          })}
        </div>

        {/* Right Sticky Live Morphing Stage Preview */}
        <div className="lg:col-span-6 lg:sticky lg:top-24">
          <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#2A3A30] bg-[#0B2D21] dark:bg-[#14201A] text-white p-6 sm:p-7 shadow-2xl overflow-hidden relative">
            <div
              className="pointer-events-none absolute -top-20 -right-20 w-60 h-60 rounded-full bg-[#C8F169]/15 blur-3xl"
              aria-hidden="true"
            />
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeStage.id}
                initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="relative z-10 space-y-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-xl bg-[#C8F169] text-[#0B2D21] flex items-center justify-center">
                      <ActiveIcon className="w-5 h-5" />
                    </span>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-[#9BCBB7]">
                        Stage {activeStage.id} Architecture
                      </div>
                      <h4 className="text-lg font-extrabold text-white">{activeStage.previewTitle}</h4>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10px] font-bold text-[#C8F169]">
                    Live Pipeline
                  </span>
                </div>

                <div className="space-y-2.5">
                  {activeStage.previewItems.map((row) => (
                    <div
                      key={row.k}
                      className="px-4 py-3 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-semibold text-white">{row.k}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          row.tone === "accent"
                            ? "bg-[#C8F169] text-[#0B2D21]"
                            : row.tone === "warn"
                            ? "bg-[#FBBF24]/20 text-[#FDE68A]"
                            : "bg-[#1C9564]/30 text-[#6EE7B7]"
                        }`}
                      >
                        {row.v}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-white/10 space-y-2">
                  {activeStage.highlights.map((h) => (
                    <div key={h} className="flex items-center gap-2 text-xs text-[#D1FAE5]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#C8F169] shrink-0" />
                      <span>{h}</span>
                    </div>
                  ))}
                </div>

                <div className="pt-2">
                  <Button
                    variant="lime"
                    size="sm"
                    shimmer
                    className="rounded-full px-5"
                    icon={<ArrowRight className="w-3.5 h-3.5" />}
                    onClick={() => navigate(activeStage.route)}
                  >
                    {activeStage.cta}
                  </Button>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
};
