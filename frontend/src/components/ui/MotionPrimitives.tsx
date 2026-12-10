import React, { useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion, useScroll, useSpring } from "framer-motion";

export const MotionRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <MotionConfig reducedMotion="user">{children}</MotionConfig>
);

export const ScrollProgressBar: React.FC = () => {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 280, damping: 32, restDelta: 0.001 });
  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className="fixed top-0 left-0 right-0 h-[3px] origin-left z-50 bg-gradient-to-r from-[#0F5132] via-[#16865B] to-[#C8F169]"
    />
  );
};

export const PageTransition: React.FC<{
  children: React.ReactNode;
  routeKey: string;
}> = ({ children, routeKey }) => (
  <motion.div
    key={routeKey}
    initial={{ opacity: 0.98, y: 4 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
  >
    {children}
  </motion.div>
);

export const StaggerGrid: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => (
  <motion.div
    initial="hidden"
    animate="show"
    variants={{
      hidden: {},
      show: { transition: { staggerChildren: 0.03 } },
    }}
    className={className}
  >
    {children}
  </motion.div>
);

export const StaggerItem: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => (
  <motion.div
    variants={{
      hidden: { opacity: 0.96, y: 4 },
      show: { opacity: 1, y: 0, transition: { duration: 0.16, ease: "easeOut" } },
    }}
    className={className}
  >
    {children}
  </motion.div>
);

export const ScrollReveal: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => (
  <motion.div
    initial={{ opacity: 0.96, y: 8 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, amount: 0.1 }}
    transition={{ duration: 0.2, ease: "easeOut" }}
    className={className}
  >
    {children}
  </motion.div>
);

export const BrandReveal: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const [visible, setVisible] = useState(() => {
    try {
      if (typeof window === "undefined") return false;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return false;
      if (sessionStorage.getItem("campusnexus_revealed") === "1") return false;
      return true;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      try {
        sessionStorage.setItem("campusnexus_revealed", "1");
      } catch {
        // ignore storage errors
      }
      setVisible(false);
      onDone?.();
    }, 650);
    return () => clearTimeout(t);
  }, [visible, onDone]);

  const dismiss = () => {
    try {
      sessionStorage.setItem("campusnexus_revealed", "1");
    } catch {
      // ignore
    }
    setVisible(false);
    onDone?.();
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: -14, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.24 }}
          className="fixed bottom-4 right-4 z-[80] pointer-events-auto rounded-xl bg-[#0F5132]/95 backdrop-blur-md text-white px-4 py-2.5 shadow-elevated border border-white/15 flex items-center gap-3"
        >
          <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2L20 7V17L12 22L4 17V7L12 2Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </div>
          <div className="text-left">
            <div className="text-[11px] font-bold tracking-[0.14em] leading-tight">CAMPUSNEXUS</div>
            <div className="text-[10px] text-[#B6DFCA]">Intelligent Campus OS</div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss welcome badge"
            className="ml-2 text-[10px] text-[#B6DFCA] hover:text-white underline"
          >
            Hide
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
