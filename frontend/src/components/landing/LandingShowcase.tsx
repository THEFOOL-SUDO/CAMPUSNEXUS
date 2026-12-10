import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Cpu,
  FileSpreadsheet,
  Map,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { motion } from "framer-motion";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { ScrollReveal } from "../ui/MotionPrimitives";
import { SpotlightCard } from "../ui/MotionExtras";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

const TIMETABLE_PILLS = [
  { col: "Mon", items: [{ label: "CS · A", tone: "dark" }, null, { label: "Lab · D", tone: "mid" }] },
  { col: "Tue", items: [null, { label: "AI · B", tone: "mid" }, null] },
  { col: "Wed", items: [{ label: "Math · C", tone: "mid" }, null, { label: "Eng · C", tone: "soft" }] },
  { col: "Thu", items: [null, { label: "Stats · B", tone: "soft" }, { label: "CS · A", tone: "dark" }] },
];

const MINI_ANALYTICS_BARS = [
  { label: "AI&DS", pct: 68 },
  { label: "CSE", pct: 95 },
  { label: "ECE", pct: 74 },
  { label: "IT", pct: 72 },
  { label: "MECH", pct: 69 },
  { label: "S&H", pct: 46 },
  { label: "LAB1", pct: 84 },
  { label: "LAB2", pct: 90 },
  { label: "SEM", pct: 58 },
];

export const LandingShowcase: React.FC<{ liveStats: any }> = ({ liveStats }) => {
  const navigate = useNavigate();
  const prefersReduced = usePrefersReducedMotion();
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(1);

  return (
    <section id="capabilities" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 w-full space-y-12">
      <ScrollReveal className="max-w-2xl space-y-3">
        <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#145C3B] dark:text-[#45B982]">
          <span className="h-[2px] w-5 bg-[#1C9564] dark:bg-[#45B982]" />
          Features &amp; Platform Architecture
        </div>
        <h2 className="text-3xl sm:text-4xl font-extrabold text-[#111E18] dark:text-[#F0F5F1] tracking-[-0.025em] leading-[1.12]">
          Everything Your Campus Needs in One Intelligent Platform.
        </h2>
        <p className="text-sm text-[#586962] dark:text-[#A0B0A5] leading-relaxed">
          Six integrated operational modules with cursor-responsive spatial controls, constraint-first CP-SAT generation, and instant disruption recovery.
        </p>
      </ScrollReveal>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Card 1: Wide Smart Scheduling Spotlight Card */}
        <SpotlightCard tilt className="lg:col-span-7 p-6 sm:p-7">
          <div className="flex flex-col sm:flex-row items-center gap-6 h-full">
            <div className="flex-1 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center transition-transform group-hover:scale-105">
                <Calendar className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[#17231D] dark:text-[#F0F5F1]">Smart CP-SAT Scheduling</h3>
              <p className="text-xs sm:text-sm text-[#586962] dark:text-[#A0B0A5] leading-relaxed">
                Generate conflict-free academic timetables across batches, faculty, classrooms, and equipped labs with honest OPTIMAL / FEASIBLE / INFEASIBLE status.
              </p>
              <button
                type="button"
                onClick={() => navigate("/scheduler")}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#145C3B] dark:text-[#45B982] hover:underline pt-1"
              >
                Open Optimization Studio <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>

            <div className="w-full sm:w-64 shrink-0 p-3.5 rounded-2xl bg-[#F4F8F5] dark:bg-[#101713] border border-[#DCE4DE] dark:border-[#2A3A30]">
              <div className="grid grid-cols-4 gap-2 text-center">
                {TIMETABLE_PILLS.map((col, ci) => (
                  <div key={col.col} className="space-y-2">
                    <div className="text-[10px] font-bold text-[#68756C] dark:text-[#A0B0A5]">{col.col}</div>
                    {col.items.map((slot, si) =>
                      slot ? (
                        <motion.div
                          key={si}
                          whileHover={prefersReduced ? undefined : { scale: 1.06, y: -1 }}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold truncate cursor-default ${
                            slot.tone === "dark"
                              ? "bg-[#0F472D] text-white"
                              : slot.tone === "mid"
                              ? "bg-[#1C9564] text-white"
                              : "bg-[#D5EFE2] dark:bg-[#1E3B2D] text-[#145C3B] dark:text-[#8CE6C0]"
                          }`}
                        >
                          {slot.label}
                        </motion.div>
                      ) : (
                        <div
                          key={si}
                          className="h-7 rounded-lg border border-dashed border-[#D3E0D7] dark:border-[#2A3A30]"
                        />
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </SpotlightCard>

        {/* Card 2: Dark Forest Accent Conflict Detection */}
        <SpotlightCard darkSurface tilt className="lg:col-span-5 p-6 sm:p-7">
          <div className="flex flex-col justify-between gap-5 h-full">
            <div className="space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-white/10 text-[#6EE7B7] flex items-center justify-center border border-white/15">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold">Independent Conflict Validation</h3>
              <p className="text-xs sm:text-sm text-[#B7D5C7] leading-relaxed">
                Separate Python verification checks all 9 hard constraints before activation. Unfeasible runs never overwrite live schedules.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/10 border border-white/10 text-xs transition-transform group-hover:translate-x-1 duration-200">
                <span className="font-medium">Dr. Aravind · Room A-102</span>
                <span className="text-[10px] font-bold text-[#C8F169]">Verified Safe</span>
              </div>
              <div className="ml-6 flex items-center justify-between px-3.5 py-2 rounded-xl bg-[#C8F169]/15 border border-[#C8F169]/35 text-xs transition-transform group-hover:-translate-x-1 duration-200">
                <span className="font-medium text-[#E5F9B7]">CSE-2A · CSE Lab 01</span>
                <span className="text-[10px] font-bold text-[#C8F169]">0 Overlap</span>
              </div>
            </div>
          </div>
        </SpotlightCard>

        {/* Card 3: Minimum-Change Recovery Diff */}
        <SpotlightCard tilt className="lg:col-span-4 p-6">
          <div className="flex flex-col justify-between gap-4 h-full">
            <div className="space-y-2">
              <div className="w-9 h-9 rounded-lg bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center">
                <RefreshCw className="w-4 h-4 group-hover:rotate-90 transition-transform duration-300" />
              </div>
              <h3 className="text-base font-bold text-[#17231D] dark:text-[#F0F5F1]">Version Diff &amp; Rollback</h3>
              <p className="text-xs text-[#586962] dark:text-[#A0B0A5] leading-relaxed">
                Minimize changed assignments during outages, inspect side-by-side diffs, and roll back instantaneously.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#F4F8F5] dark:bg-[#101713] border border-[#DCE4DE] dark:border-[#2A3A30] text-[11px] font-mono space-y-1">
              <div className="text-[#C53838] dark:text-[#F87171]">- RM-A104 (Thu P2 · Outage)</div>
              <div className="text-[#145C3B] dark:text-[#45B982] font-bold">+ CS-Lab 02 (Thu P2 · Preserved)</div>
            </div>
          </div>
        </SpotlightCard>

        {/* Card 4: Resource Intelligence Interactive Bar Chart */}
        <SpotlightCard tilt className="lg:col-span-4 p-6">
          <div className="flex flex-col justify-between gap-4 h-full">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-lg bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center">
                  <Activity className="w-4 h-4" />
                </div>
                {hoveredBarIdx !== null && (
                  <span className="px-2 py-0.5 rounded-full bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] text-[10px] font-bold tabular-nums">
                    {MINI_ANALYTICS_BARS[hoveredBarIdx].label}: {MINI_ANALYTICS_BARS[hoveredBarIdx].pct}%
                  </span>
                )}
              </div>
              <h3 className="text-base font-bold text-[#17231D] dark:text-[#F0F5F1]">Resource Intelligence</h3>
              <p className="text-xs text-[#586962] dark:text-[#A0B0A5] leading-relaxed">
                Spot underutilized rooms and peak-slot bottlenecks directly from database telemetry.
              </p>
            </div>
            <div className="h-16 flex items-end gap-1.5 pt-2">
              {MINI_ANALYTICS_BARS.map((bar, idx) => (
                <button
                  key={bar.label}
                  type="button"
                  aria-label={`${bar.label} ${bar.pct}%`}
                  onMouseEnter={() => setHoveredBarIdx(idx)}
                  onFocus={() => setHoveredBarIdx(idx)}
                  className={`flex-1 rounded-t-md transition-all duration-200 ${
                    hoveredBarIdx === idx
                      ? "bg-[#145C3B] dark:bg-[#C8F169] scale-y-105 origin-bottom"
                      : idx === 1 || idx === 7
                      ? "bg-[#1C9564] dark:bg-[#45B982]"
                      : "bg-[#CFE4D7] dark:bg-[#23392E]"
                  }`}
                  style={{ height: `${bar.pct}%` }}
                />
              ))}
            </div>
          </div>
        </SpotlightCard>

        {/* Card 5: Multi-Sheet Import + Celery Queue */}
        <SpotlightCard tilt className="lg:col-span-4 p-6">
          <div className="flex flex-col justify-between gap-4 h-full">
            <div className="space-y-2">
              <div className="w-9 h-9 rounded-lg bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold text-[#17231D] dark:text-[#F0F5F1]">Import Wizard &amp; Celery</h3>
              <p className="text-xs text-[#586962] dark:text-[#A0B0A5] leading-relaxed">
                Validate multi-sheet `.xlsx`/`.csv` uploads safely with atomic rollback, Demo/Real isolation, and 6-role RBAC.
              </p>
            </div>
            <div className="space-y-1.5 text-[11px]">
              {["Faculty_Load.xlsx", "Rooms_Capacity.csv"].map((f) => (
                <div
                  key={f}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#F4F8F5] dark:bg-[#101713] border border-[#DCE4DE] dark:border-[#2A3A30] transition-colors group-hover:border-[#A7CFC0]"
                >
                  <span className="font-medium text-[#17231D] dark:text-[#F0F5F1]">{f}</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#1C9564] dark:text-[#45B982]" />
                </div>
              ))}
            </div>
          </div>
        </SpotlightCard>

        {/* Card 6: Full-Width 3D Digital Twin Showcase */}
        <SpotlightCard className="lg:col-span-12 p-6 sm:p-7">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-4">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[#145C3B] dark:text-[#45B982]">
                <Map className="w-4 h-4" /> Spatial Digital Twin • 3D &amp; 2D Blueprint
              </div>
              <h3 className="text-2xl font-bold text-[#17231D] dark:text-[#F0F5F1] tracking-tight">
                Procedural 3D Campus Visualization Backed by Live Allocations
              </h3>
              <p className="text-xs sm:text-sm text-[#586962] dark:text-[#A0B0A5] leading-relaxed">
                Orbit multi-storey academic blocks, switch to single-floor cutaways, inspect real-time room occupancy and next available slots, edit schematic geometry with tracked provenance (<code className="px-1 py-0.5 rounded bg-[#F0F3EF] dark:bg-[#1E2B23]">estimated</code>, <code className="px-1 py-0.5 rounded bg-[#F0F3EF] dark:bg-[#1E2B23]">uploaded</code>, <code className="px-1 py-0.5 rounded bg-[#F0F3EF] dark:bg-[#1E2B23]">verified</code>), or fall back seamlessly to 2D blueprints.
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge tone="green">Available</Badge>
                <Badge tone="blue">Occupied</Badge>
                <Badge tone="amber">Upcoming</Badge>
                <Badge tone="red">Maintenance</Badge>
                <Badge tone="neutral">Geometry: Estimated &amp; Editable</Badge>
              </div>
              <div className="pt-1 flex flex-wrap gap-3">
                <Button shimmer icon={<Map className="w-4 h-4" />} onClick={() => navigate("/digital-twin")}>
                  Open Interactive 3D Digital Twin
                </Button>
                <Button variant="outline" icon={<Cpu className="w-4 h-4" />} onClick={() => navigate("/timetable")}>
                  Master Timetable Grid
                </Button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden border border-[#DCE4DE] dark:border-[#2A3A30] bg-[#F7F8F6] dark:bg-[#101713] shadow-sm">
                <img
                  src="/assets/campus_hero_art.jpg"
                  alt="Illustrative isometric campus architectural concept showing multi-storey academic blocks, terracotta roofs, walkways, and green zones"
                  className="w-full h-auto max-h-[300px] object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
                <div className="absolute top-3 left-3">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/95 dark:bg-[#17211B]/95 backdrop-blur-sm border border-[#DCE4DE] dark:border-[#2A3A30] text-[11px] font-semibold text-[#17231D] dark:text-[#F0F5F1] shadow-sm">
                    <span className="w-2 h-2 rounded-full bg-[#1C9564]" />
                    Illustrative Concept Artwork
                  </span>
                </div>
                <div className="absolute bottom-3 right-3 px-3 py-1 rounded-lg bg-[#101713]/85 text-white text-[11px] font-semibold border border-white/15 tabular-nums">
                  {liveStats?.metrics
                    ? `${liveStats.metrics.available_classrooms + liveStats.metrics.available_labs} Live Campus Spaces`
                    : "Three.js + 2D Fallback"}
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#68756C] dark:text-[#A0B0A5]">
                <span>RMKCET-inspired schematic concept (never claimed as surveyed dimensions)</span>
                <span className="font-semibold text-[#145C3B] dark:text-[#45B982]">WebGL / SVG Ready</span>
              </div>
            </div>
          </div>
        </SpotlightCard>
      </div>
    </section>
  );
};
