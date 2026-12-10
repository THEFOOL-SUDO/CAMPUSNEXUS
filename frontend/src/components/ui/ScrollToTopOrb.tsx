import React, { useState } from "react";
import { ArrowUp } from "lucide-react";
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "framer-motion";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

/**
 * Floating circular orbital scroll-progress button that reveals cleanly after scrolling 260px.
 */
export function ScrollToTopOrb() {
  const { scrollY, scrollYProgress } = useScroll();
  const [visible, setVisible] = useState(false);
  const prefersReduced = usePrefersReducedMotion();

  useMotionValueEvent(scrollY, "change", (latest) => {
    setVisible(latest > 260);
  });

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: prefersReduced ? "auto" : "smooth" });
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          onClick={scrollToTop}
          aria-label="Scroll back to top"
          title="Back to top"
          initial={prefersReduced ? false : { opacity: 0, scale: 0.85, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={prefersReduced ? undefined : { opacity: 0, scale: 0.85, y: 12 }}
          transition={{ duration: 0.2 }}
          className="fixed bottom-5 right-5 z-40 w-12 h-12 rounded-full bg-white dark:bg-[#17211B] border border-[#DCE4DE] dark:border-[#2A3A30] shadow-xl flex items-center justify-center group hover:-translate-y-0.5 transition-transform"
        >
          <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
            <circle
              cx="24"
              cy="24"
              r="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              className="text-[#E3E9E3] dark:text-[#2A3A30]"
            />
            <motion.circle
              cx="24"
              cy="24"
              r="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="text-[#145C3B] dark:text-[#45B982]"
              style={{ pathLength: scrollYProgress }}
            />
          </svg>
          <ArrowUp className="w-4 h-4 text-[#145C3B] dark:text-[#45B982] relative z-10 group-hover:-translate-y-0.5 transition-transform" />
        </motion.button>
      )}
    </AnimatePresence>
  );
}
