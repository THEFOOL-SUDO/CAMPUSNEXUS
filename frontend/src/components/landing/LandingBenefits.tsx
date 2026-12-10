import React from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Clock,
  FlaskConical,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Button } from "../ui/Button";
import { SpotlightCard } from "../ui/MotionExtras";
import { ScrollReveal } from "../ui/MotionPrimitives";

const BENEFITS = [
  {
    num: "01",
    icon: ShieldCheck,
    title: "Reduced scheduling conflicts",
    body: "Hard constraint overlaps are prevented by OR-Tools CP-SAT and caught by an independent verifier before publishing.",
  },
  {
    num: "02",
    icon: Building2,
    title: "Better classroom utilization",
    body: "Student batches match optimal seat capacities across blocks so rooms neither overflow nor sit half-empty.",
  },
  {
    num: "03",
    icon: FlaskConical,
    title: "Efficient laboratory allocation",
    body: "Practical sessions are matched directly to rooms carrying required GPU, networking, or dual-boot lab infrastructure.",
  },
  {
    num: "04",
    icon: Clock,
    title: "Faster emergency rescheduling",
    body: "A validated alternative room or slot runs asynchronously in Celery without invalidating existing unaffected classes.",
  },
  {
    num: "05",
    icon: Users,
    title: "Reduced manual workload",
    body: "Coordinators eliminate spreadsheet conflicts, phone chases, and manual re-keying with multi-sheet `.xlsx` import checks.",
  },
  {
    num: "06",
    icon: Sparkles,
    title: "Honest workspace & RMKCET governance",
    body: "Strict Demo vs. Real Institution workspace separation with 6-role RBAC, immutable audit trails, and grounded Copilot.",
  },
];

export const LandingBenefits: React.FC = () => {
  const navigate = useNavigate();

  return (
    <section
      id="benefits"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-16 w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-start"
    >
      {/* Sticky Left Column */}
      <ScrollReveal className="lg:col-span-5 lg:sticky lg:top-24 space-y-5">
        <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#145C3B] dark:text-[#45B982]">
          <span className="h-[2px] w-5 bg-[#1C9564] dark:bg-[#45B982]" />
          Benefits &amp; Institutional Rigor
        </div>
        <h2 className="text-3xl sm:text-4xl font-extrabold text-[#111E18] dark:text-[#F0F5F1] tracking-[-0.025em] leading-[1.1]">
          Less firefighting. More teaching time.
        </h2>
        <p className="text-sm text-[#586962] dark:text-[#A0B0A5] leading-relaxed">
          Built specifically for{" "}
          <strong className="text-[#17231D] dark:text-[#F0F5F1]">R.M.K. College of Engineering and Technology (RMKCET)</strong>{" "}
          PS 06 operations—removing repetitive timetable coordination while safeguarding data provenance.
        </p>

        {/* Manual vs CAMPUSNEXUS dark comparison badge */}
        <SpotlightCard darkSurface tilt className="p-6 shadow-lg">
          <div className="space-y-4">
            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#6EE7B7]">
              One Room Change, Handled
            </div>
            <div className="grid grid-cols-2 gap-4 items-center">
              <div>
                <div className="text-[11px] text-[#9BCBB7]">Manually</div>
                <div className="text-base sm:text-lg font-extrabold line-through decoration-[#F87171] decoration-2 text-white/90 mt-0.5">
                  Calls &amp; sheets
                </div>
              </div>
              <div className="border-l border-white/15 pl-4">
                <div className="text-[11px] text-[#9BCBB7]">With CAMPUSNEXUS</div>
                <div className="text-base sm:text-lg font-extrabold text-[#C8F169] mt-0.5">
                  Validated click
                </div>
              </div>
            </div>
            <div className="pt-2">
              <Button
                variant="lime"
                size="sm"
                shimmer
                className="rounded-full px-4"
                icon={<ArrowRight className="w-3.5 h-3.5" />}
                onClick={() => navigate("/dashboard")}
              >
                Launch Operations Console
              </Button>
            </div>
          </div>
        </SpotlightCard>
      </ScrollReveal>

      {/* Right Numbered 01-06 Grid */}
      <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
        {BENEFITS.map((b) => {
          const Icon = b.icon;
          return (
            <SpotlightCard key={b.num} tilt className="p-5">
              <div className="flex flex-col justify-between gap-4 h-full">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-9 h-9 rounded-full bg-[#E8F6EE] dark:bg-[#1E2E26] text-[#145C3B] dark:text-[#45B982] flex items-center justify-center transition-transform group-hover:scale-110">
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-bold tabular-nums text-[#A0B0A5] group-hover:text-[#145C3B] dark:group-hover:text-[#45B982] transition-colors">
                      {b.num}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-[#17231D] dark:text-[#F0F5F1]">{b.title}</h3>
                  <p className="text-xs text-[#586962] dark:text-[#A0B0A5] leading-relaxed">{b.body}</p>
                </div>
                <div className="h-[2px] w-full bg-[#EFF3F0] dark:bg-[#24332A] group-hover:bg-[#1C9564]/40 transition-colors" />
              </div>
            </SpotlightCard>
          );
        })}
      </div>
    </section>
  );
};
