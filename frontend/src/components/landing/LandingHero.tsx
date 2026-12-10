import React, { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Cpu, Layers, ShieldCheck } from "lucide-react";
import { motion, useScroll, useTransform } from "framer-motion";
import { Button } from "../ui/Button";
import { AnimatedNumber } from "../ui/MotionExtras";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

const BAR_HEIGHTS = [62, 76, 88, 70, 82, 46];
const BAR_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const LandingHero: React.FC<{ liveStats: any }> = ({ liveStats }) => {
  const navigate = useNavigate();
  const prefersReduced = usePrefersReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });

  const orbParallaxY = useTransform(scrollYProgress, [0, 1], [0, 96]);
  const windowTiltX = useTransform(scrollYProgress, [0, 0.65], [3.5, 0]);
  const windowScrollY = useTransform(scrollYProgress, [0, 1], [0, -24]);

  const metrics = liveStats?.metrics;
  const classroomsUsed = metrics?.available_classrooms ?? 24;
  const classroomsTotal = metrics?.total_classrooms ?? 24;
  const labsUsed = metrics?.available_labs ?? 6;
  const labsTotal = metrics?.total_labs ?? 6;
  const facultyCount = metrics?.total_faculty ?? 42;
  const seatPct = Number(metrics?.seat_utilization_pct ?? 94.4);
  const scheduledSessions = metrics?.scheduled_sessions ?? 134;
  const requiredSessions = metrics?.required_sessions ?? 134;

  return (
    <section
      ref={heroRef}
      id="hero"
      className="relative overflow-hidden border-b border-[#DCE4DE] dark:border-[#24332A] bg-gradient-to-br from-[#F7FAF8] via-[#FFFFFF] to-[#E6F5ED] dark:from-[#0C1410] dark:via-[#101713] dark:to-[#13261D] transition-colors duration-200"
    >
      {/* Parallax Ambient Glows */}
      <motion.div
        style={prefersReduced ? undefined : { y: orbParallaxY }}
        className="pointer-events-none absolute -top-28 -right-24 h-[460px] w-[460px] rounded-full bg-[#2DD4BF]/18 dark:bg-[#45B982]/14 blur-3xl"
        aria-hidden="true"
      />
      <motion.div
        style={prefersReduced ? undefined : { y: orbParallaxY }}
        className="pointer-events-none absolute -bottom-24 left-12 h-[320px] w-[320px] rounded-full bg-[#C8F169]/22 dark:bg-[#145C3B]/20 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.3] dark:opacity-[0.12]"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--border-subtle) 1px, transparent 1px), linear-gradient(to bottom, var(--border-subtle) 1px, transparent 1px)",
          backgroundSize: "42px 42px",
        }}
      />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
        {/* Left Editorial Column */}
        <motion.div
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          className="lg:col-span-5 space-y-6"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E8F6EE] dark:bg-[#1A2C23] border border-[#C1DFCE] dark:border-[#2A3E33] text-[11px] font-bold uppercase tracking-[0.06em] text-[#145C3B] dark:text-[#45B982]">
            <span className="h-2 w-2 rounded-full bg-[#1C9564] dark:bg-[#45B982] animate-pulse" />
            <span>RMKCET • PS 06 Campus Operating System</span>
          </div>

          <h1 className="text-4xl sm:text-[52px] font-extrabold tracking-[-0.035em] text-[#111E18] dark:text-[#F0F5F1] leading-[1.06]">
            A Smarter Way to{" "}
            <span className="text-[#167A55] dark:text-[#45B982]">Run Your Campus.</span>
          </h1>

          <p className="text-sm sm:text-base text-[#526259] dark:text-[#A0B0A5] leading-relaxed max-w-xl">
            Transform academic scheduling with{" "}
            <strong className="text-[#17231D] dark:text-[#F0F5F1]">OR-Tools CP-SAT</strong> optimization. Allocate
            classrooms, laboratories, and faculty across weekly slots while eliminating conflicts and recovering from
            disruptions in seconds.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              size="lg"
              shimmer
              className="rounded-full px-6"
              icon={<ArrowRight className="w-4 h-4" />}
              onClick={() => {
                const el = document.getElementById("capabilities");
                if (el) el.scrollIntoView({ behavior: "smooth" });
                else navigate("/dashboard");
              }}
            >
              Explore Features
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="rounded-full px-6"
              onClick={() => navigate("/dashboard")}
            >
              Launch Demo Operations
            </Button>
          </div>

          {/* 3 Compact Feature Badges */}
          <div className="pt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#3D4F49] dark:text-[#B6C7BC]">
            <div className="flex items-center gap-2 font-medium">
              <span className="h-6 w-6 rounded-md bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center shrink-0">
                <Layers className="w-3.5 h-3.5" />
              </span>
              <span>CP-SAT Resource Allocation</span>
            </div>
            <div className="flex items-center gap-2 font-medium">
              <span className="h-6 w-6 rounded-md bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
              <span>Zero Hard-Constraint Clashes</span>
            </div>
            <div className="flex items-center gap-2 font-medium">
              <span className="h-6 w-6 rounded-md bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center shrink-0">
                <Cpu className="w-3.5 h-3.5" />
              </span>
              <span>Dynamic Emergency Recovery</span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#DCE4DE] dark:border-[#24332A] flex flex-wrap items-center gap-2 text-[11px] text-[#68756C] dark:text-[#A0B0A5]">
            <span className="px-2 py-0.5 rounded-full bg-[#FEF7E8] dark:bg-[#2F2514] text-[#B47814] dark:text-[#F5B942] font-semibold border border-[#F6DDA8] dark:border-[#54401D]">
              Synthetic Demo Workspace
            </span>
            <span className="tabular-nums">
              {metrics
                ? `Live DB: ${scheduledSessions}/${requiredSessions} scheduled • ${
                    liveStats?.active_timetable
                      ? `v${liveStats.active_timetable.version_number} ${liveStats.active_timetable.solver_status}`
                      : "OPTIMAL Ready"
                  }`
                : "Connects live to FastAPI SQLite workspace telemetry."}
            </span>
          </div>
        </motion.div>

        {/* Right Floating Multi-Layered Browser Window Preview with Scroll Perspective */}
        <motion.div
          initial={false}
          style={
            prefersReduced
              ? undefined
              : {
                  rotateX: windowTiltX,
                  y: windowScrollY,
                  transformPerspective: 1200,
                }
          }
          className="lg:col-span-7 relative pt-4 pb-10 sm:px-4"
        >
          {/* Back Layered Offset Frame */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-1 left-10 right-2 bottom-14 rounded-2xl bg-white/60 dark:bg-[#17211B]/55 border border-[#D4E2D8] dark:border-[#2A3A30] shadow-sm"
          />

          {/* Primary Window Mockup */}
          <div className="relative rounded-2xl bg-white dark:bg-[#17211B] border border-[#DCE4DE] dark:border-[#2A3A30] shadow-[0_26px_60px_-16px_rgba(15,81,50,0.24)] dark:shadow-[0_26px_60px_-16px_rgba(0,0,0,0.7)] overflow-hidden transition-shadow duration-300 hover:shadow-[0_32px_68px_-14px_rgba(20,92,59,0.28)]">
            {/* macOS Chrome Bar */}
            <div className="h-9 px-4 border-b border-[#E8EFEA] dark:border-[#24332A] bg-[#F8FBF9] dark:bg-[#131C17] flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#F87171]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#FBBF24]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#34D399]" />
              </div>
              <div className="px-3 py-0.5 rounded-md bg-white dark:bg-[#1E2B23] border border-[#E3E9E3] dark:border-[#2A3A30] text-[10px] font-medium text-[#68756C] dark:text-[#A0B0A5]">
                campusnexus / overview
              </div>
              <span className="text-[10px] font-bold text-[#145C3B] dark:text-[#45B982]">
                {liveStats?.active_timetable ? `v${liveStats.active_timetable.version_number}` : "v1"}
              </span>
            </div>

            {/* Inner Window Split */}
            <div className="flex min-h-[300px]">
              <div className="w-11 shrink-0 bg-[#0E3C2B] dark:bg-[#0D1A14] py-3 flex flex-col items-center gap-3 border-r border-white/10">
                <span className="w-7 h-7 rounded-lg bg-[#2DD4BF]/25 border border-[#45B982]/40 text-[#6EE7B7] flex items-center justify-center text-[10px] font-bold">
                  CN
                </span>
                {[1, 2, 3, 4].map((dot) => (
                  <span key={dot} className="w-5 h-1.5 rounded-full bg-white/15" />
                ))}
              </div>

              <div className="flex-1 p-4 space-y-3.5 bg-[#FAFDFB] dark:bg-[#141D18]">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#1B2620] border border-[#E6EFE9] dark:border-[#2A3A30]">
                    <div className="text-[10px] text-[#68756C] dark:text-[#A0B0A5]">Classrooms</div>
                    <div className="text-lg font-extrabold text-[#111E18] dark:text-[#F0F5F1] tabular-nums leading-tight mt-0.5">
                      <AnimatedNumber value={classroomsUsed} />
                    </div>
                    <div className="text-[9px] text-[#68756C] dark:text-[#A0B0A5]">of {classroomsTotal} active</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#1B2620] border border-[#E6EFE9] dark:border-[#2A3A30]">
                    <div className="text-[10px] text-[#68756C] dark:text-[#A0B0A5]">Available labs</div>
                    <div className="text-lg font-extrabold text-[#111E18] dark:text-[#F0F5F1] tabular-nums leading-tight mt-0.5">
                      <AnimatedNumber value={labsUsed} />
                    </div>
                    <div className="text-[9px] text-[#68756C] dark:text-[#A0B0A5]">of {labsTotal} equip. ready</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#1B2620] border border-[#E6EFE9] dark:border-[#2A3A30]">
                    <div className="text-[10px] text-[#68756C] dark:text-[#A0B0A5]">Faculty online</div>
                    <div className="text-lg font-extrabold text-[#111E18] dark:text-[#F0F5F1] tabular-nums leading-tight mt-0.5">
                      <AnimatedNumber value={facultyCount} />
                    </div>
                    <div className="text-[9px] text-[#68756C] dark:text-[#A0B0A5]">Zero double-book</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#C8F169]/35 dark:bg-[#1E3529] border border-[#A7D83B]/50 dark:border-[#45B982]/40">
                    <div className="text-[10px] font-medium text-[#145C3B] dark:text-[#8CE6C0]">Seat Fit</div>
                    <div className="text-lg font-extrabold text-[#145C3B] dark:text-[#C8F169] tabular-nums leading-tight mt-0.5">
                      <AnimatedNumber value={seatPct} decimals={1} suffix="%" />
                    </div>
                    <div className="text-[9px] font-semibold text-[#167A55] dark:text-[#45B982]">
                      {scheduledSessions}/{requiredSessions} slots
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-7 p-3 rounded-xl bg-white dark:bg-[#1B2620] border border-[#E6EFE9] dark:border-[#2A3A30]">
                    <div className="flex items-center justify-between text-[10px] mb-2.5">
                      <span className="font-semibold text-[#17231D] dark:text-[#F0F5F1]">Weekly room utilization</span>
                      <span className="text-[#68756C] dark:text-[#A0B0A5]">Demo Snapshot</span>
                    </div>
                    <div className="h-24 flex items-end gap-2 pt-2">
                      {BAR_HEIGHTS.map((h, i) => (
                        <div key={BAR_DAYS[i]} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                          <div className="w-full flex-1 flex items-end rounded-md bg-[#F0F4F1] dark:bg-[#121A16] overflow-hidden">
                            <motion.div
                              initial={prefersReduced ? false : { height: 0 }}
                              animate={{ height: `${h}%` }}
                              transition={{ duration: 0.45, delay: 0.06 * i, ease: [0.22, 1, 0.36, 1] }}
                              className={`w-full rounded-t-md ${
                                i === 2
                                  ? "bg-gradient-to-t from-[#145C3B] to-[#2DD4BF]"
                                  : "bg-[#2C6B59] dark:bg-[#235743]"
                              }`}
                            />
                          </div>
                          <span className="text-[9px] text-[#68756C] dark:text-[#A0B0A5]">{BAR_DAYS[i]}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="sm:col-span-5 p-3 rounded-xl bg-white dark:bg-[#1B2620] border border-[#E6EFE9] dark:border-[#2A3A30] space-y-2">
                    <div className="text-[10px] font-semibold text-[#17231D] dark:text-[#F0F5F1]">Upcoming sessions</div>
                    {[
                      { slot: "08:30", subj: "Data Structures", meta: "CSE-2A · RM-A101" },
                      { slot: "10:30", subj: "AI Systems Lab", meta: "AIDS-3A · Lab 02" },
                      { slot: "13:00", subj: "VLSI Design", meta: "ECE-3A · RM-B201" },
                    ].map((row) => (
                      <div key={row.subj} className="flex items-center gap-2 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-[#E8F6EE] dark:bg-[#23382D] text-[#145C3B] dark:text-[#45B982] font-bold tabular-nums shrink-0">
                          {row.slot}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-[#17231D] dark:text-[#F0F5F1] truncate">{row.subj}</div>
                          <div className="text-[9px] text-[#68756C] dark:text-[#A0B0A5] truncate">{row.meta}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                  <div className="px-3 py-1.5 rounded-lg bg-[#FEF7E8] dark:bg-[#2B2214] border border-[#F6DDA8] dark:border-[#4F3B1B] text-[#9A640D] dark:text-[#F5B942] font-medium truncate">
                    ⚠ Lab 01 maintenance event flagged
                  </div>
                  <div className="px-3 py-1.5 rounded-lg bg-[#E8F6EE] dark:bg-[#193024] border border-[#BFE3D2] dark:border-[#294D3B] text-[#145C3B] dark:text-[#6EE7B7] font-semibold truncate">
                    ✓ Moved to CS-Lab 02 • zero conflicts
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Floating Corner Pill 1 */}
          <motion.div
            initial={false}
            whileHover={prefersReduced ? undefined : { scale: 1.03, y: -2 }}
            className="hidden sm:flex items-center gap-2.5 absolute -top-2 right-0 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1B2620] border border-[#DCE4DE] dark:border-[#2F4438] shadow-lg"
          >
            <span className="w-7 h-7 rounded-full bg-[#E8F6EE] dark:bg-[#145C3B] text-[#145C3B] dark:text-[#C8F169] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
            <div className="leading-tight">
              <div className="text-[11px] font-bold text-[#17231D] dark:text-[#F0F5F1]">Conflict resolved</div>
              <div className="text-[10px] text-[#68756C] dark:text-[#A0B0A5]">Alternative lab validated</div>
            </div>
          </motion.div>

          {/* Floating Corner Card 2 — cleanly offset below preview edge */}
          <motion.div
            initial={false}
            whileHover={prefersReduced ? undefined : { scale: 1.03, y: -2 }}
            className="hidden sm:block absolute bottom-0 -left-2 w-48 px-4 py-3 rounded-xl bg-[#0D3326] dark:bg-[#132920] text-white border border-[#1E5944] shadow-xl"
          >
            <div className="flex items-center justify-between text-[10px] text-[#9BCBB7]">
              <span>Seat utilization</span>
              <span>↗</span>
            </div>
            <div className="text-xl font-extrabold tabular-nums mt-0.5 text-white">
              <AnimatedNumber value={seatPct} decimals={1} suffix="%" />
            </div>
            <div className="mt-2 h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#C8F169] transition-[width] duration-500"
                style={{ width: `${Math.min(100, Math.round(seatPct))}%` }}
              />
            </div>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
};
