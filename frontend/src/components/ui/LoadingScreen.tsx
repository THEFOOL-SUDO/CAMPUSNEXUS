import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface LoadingScreenProps {
  /** Brief initial entrance brand reveal; never blocks user interaction for long or in tests. */
  minDurationMs?: number;
}

export function LoadingScreen({ minDurationMs = 340 }: LoadingScreenProps) {
  const prefersReduced = useReducedMotion();
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      if (window.sessionStorage?.getItem("campusnexus_boot_seen") === "1") return false;
    } catch {
      return false;
    }
    return !prefersReduced;
  });

  useEffect(() => {
    if (!visible) return;
    try {
      window.sessionStorage?.setItem("campusnexus_boot_seen", "1");
    } catch {
      // ignore storage unavailable in test runners
    }
    const timer = window.setTimeout(() => setVisible(false), minDurationMs);
    return () => window.clearTimeout(timer);
  }, [visible, minDurationMs]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          aria-hidden="true"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } }}
          className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center bg-[#F7F8F6] dark:bg-[#101713]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="flex items-center gap-3 rounded-2xl border border-[#E3E9E3] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] px-5 py-3 shadow-lg"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#145C3B] dark:bg-[#45B982] text-xs font-bold tracking-tight text-white dark:text-[#101713]">
              CN
            </div>
            <div>
              <div className="text-xs font-semibold tracking-tight text-[#17231D] dark:text-[#F0F5F1]">
                CAMPUSNEXUS
              </div>
              <div className="text-[10px] font-medium text-[#68756C] dark:text-[#A0B0A5]">
                Initializing Operating Canvas…
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
