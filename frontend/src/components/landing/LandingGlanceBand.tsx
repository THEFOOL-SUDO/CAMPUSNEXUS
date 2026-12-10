import React, { useRef } from "react";
import { Info } from "lucide-react";
import { motion, useScroll, useTransform } from "framer-motion";
import { ScrollReveal } from "../ui/MotionPrimitives";
import { AnimatedNumber, SpotlightCard } from "../ui/MotionExtras";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

export const LandingGlanceBand: React.FC<{ liveStats: any }> = ({ liveStats }) => {
  const m = liveStats?.metrics;
  const bandRef = useRef<HTMLElement>(null);
  const prefersReduced = usePrefersReducedMotion();
  const { scrollYProgress } = useScroll({
    target: bandRef,
    offset: ["start end", "end start"],
  });
  const gridY = useTransform(scrollYProgress, [0, 1], [-18, 18]);

  const stats = [
    {
      num: m ? Number(m.total_classrooms) : 24,
      suffix: "",
      title: "Classrooms",
      desc: "Mapped with capacity, building, floor, and equipment rules",
    },
    {
      num: m ? Number(m.total_labs) : 6,
      suffix: "",
      title: "Laboratories",
      desc: "Tracked with dedicated hardware & specialized equipment locks",
    },
    {
      num: m ? Number(m.seat_utilization_pct) : 94.4,
      decimals: 1,
      suffix: "%",
      accentSuffix: true,
      title: "Seat Efficiency",
      desc: "Headcount-to-capacity fit verified from active schedule",
    },
    {
      num: m ? Number(m.scheduling_conflicts ?? 0) : 0,
      suffix: "",
      padZero: true,
      title: "Hard Conflicts",
      desc: "Verified independently by post-solve Python validator",
    },
  ];

  return (
    <section
      ref={bandRef}
      aria-label="Campus at a glance"
      className="relative overflow-hidden bg-[#0A2E23] dark:bg-[#081913] text-white py-14 sm:py-16 border-b border-[#164A39]"
    >
      <motion.div
        style={prefersReduced ? undefined : { y: gridY }}
        className="pointer-events-none absolute -inset-y-8 inset-x-0 opacity-[0.14]"
        aria-hidden="true"
      >
        <div
          className="h-full w-full"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.22) 1px, transparent 1px)",
            backgroundSize: "52px 52px",
          }}
        />
      </motion.div>

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#6EE7B7]">
            Campus at a Glance
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-[#D1FAE5]">
            <Info className="w-3.5 h-3.5 text-[#C8F169]" />
            {m ? "Live Demo Workspace DB Snapshot (Synthetic)" : "Synthetic Demo Baseline Figures"}
          </span>
        </div>

        <ScrollReveal>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {stats.map((s) => (
              <SpotlightCard
                key={s.title}
                darkSurface
                tilt
                className="p-6 !bg-white/[0.04] !from-transparent !to-transparent !border-white/15 backdrop-blur-sm"
              >
                <div className="space-y-2">
                  <div className="text-4xl sm:text-5xl font-extrabold tracking-tight tabular-nums leading-none flex items-baseline">
                    {s.padZero && s.num < 10 ? <span>0</span> : null}
                    <AnimatedNumber value={s.num} decimals={s.decimals ?? 0} />
                    {s.suffix && (
                      <span className={s.accentSuffix ? "text-[#C8F169]" : "text-white"}>{s.suffix}</span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-white pt-1">{s.title}</div>
                  <p className="text-xs text-[#A7C4B7] leading-relaxed">{s.desc}</p>
                </div>
              </SpotlightCard>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
};
