import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { api } from "../api/client";
import { LandingBenefits } from "../components/landing/LandingBenefits";
import { LandingGlanceBand } from "../components/landing/LandingGlanceBand";
import { LandingHero } from "../components/landing/LandingHero";
import { LandingInteractivePreview } from "../components/landing/LandingInteractivePreview";
import { LandingShowcase } from "../components/landing/LandingShowcase";
import { LandingWorkflowStory } from "../components/landing/LandingWorkflowStory";
import { Button } from "../components/ui/Button";
import { ScrollProgressBar } from "../components/ui/MotionPrimitives";
import { ScrollToTopOrb } from "../components/ui/ScrollToTopOrb";
import { ThemeToggle } from "../components/ui/ThemeToggle";

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const [liveStats, setLiveStats] = useState<any>(null);

  useEffect(() => {
    api.dashboard().then(setLiveStats).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-[#F7F8F6] dark:bg-[#101713] text-[#17231D] dark:text-[#F0F5F1] flex flex-col relative transition-colors duration-200">
      <ScrollProgressBar />

      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#17211B]/95 backdrop-blur border-b border-[#DCE4DE] dark:border-[#2A3A30] transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="w-9 h-9 rounded-full bg-[#0F5132] dark:bg-[#45B982] flex items-center justify-center shadow-sm">
              <svg viewBox="0 0 24 24" className="w-4.5 h-4.5 text-white dark:text-[#101713]" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M12 2L20 7V17L12 22L4 17V7L12 2Z" />
                <circle cx="12" cy="12" r="2.8" />
              </svg>
            </div>
            <div>
              <div className="text-sm font-extrabold tracking-tight text-[#111E18] dark:text-[#F0F5F1]">
                CAMPUSNEXUS
              </div>
              <div className="text-[10px] font-medium text-[#68756C] dark:text-[#A0B0A5]">
                RMKCET • PS 06 OS
              </div>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-7 text-xs font-semibold text-[#526259] dark:text-[#A0B0A5]">
            <a href="#hero" className="hover:text-[#145C3B] dark:hover:text-[#45B982] transition-colors">Home</a>
            <a href="#capabilities" className="hover:text-[#145C3B] dark:hover:text-[#45B982] transition-colors">Features</a>
            <a href="#preview" className="hover:text-[#145C3B] dark:hover:text-[#45B982] transition-colors">Reschedule Demo</a>
            <a href="#benefits" className="hover:text-[#145C3B] dark:hover:text-[#45B982] transition-colors">Benefits</a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => navigate("/digital-twin")}
            >
              3D Twin
            </Button>
            <Button
              size="sm"
              className="rounded-full px-4 whitespace-nowrap"
              icon={<ArrowRight className="w-3.5 h-3.5" />}
              onClick={() => navigate("/dashboard")}
            >
              <span className="sm:hidden">Launch Demo</span>
              <span className="hidden sm:inline">Get Started</span>
            </Button>
          </div>
        </div>
      </header>

      <LandingHero liveStats={liveStats} />
      <LandingGlanceBand liveStats={liveStats} />
      <LandingShowcase liveStats={liveStats} />
      <LandingWorkflowStory />
      <LandingInteractivePreview />
      <LandingBenefits />
      <ScrollToTopOrb />

      <footer className="mt-auto border-t border-[#DCE4DE] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] py-6 px-4 sm:px-6 text-xs text-[#68756C] dark:text-[#A0B0A5] transition-colors">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>CAMPUSNEXUS • Intelligent Campus Operating System (PS 06)</span>
          <span>R.M.K. College of Engineering and Technology (RMKCET) Context • Demo &amp; Real Workspaces Strictly Isolated</span>
        </div>
      </footer>
    </div>
  );
};
