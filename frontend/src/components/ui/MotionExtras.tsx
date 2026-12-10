import React, { useEffect, useRef, useState } from "react";
import { motion, useMotionTemplate, useMotionValue, useSpring } from "framer-motion";
import { useOptionalTheme } from "../../context/ThemeContext";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
}

/**
 * Smoothly interpolates numeric metrics with tabular-nums alignment.
 * Immediately snaps when prefers-reduced-motion is enabled or in non-RAF environments.
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  durationMs = 460,
  className = "",
}: AnimatedNumberProps) {
  const prefersReduced = usePrefersReducedMotion();
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    if (prefersReduced || typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const from = prevRef.current;
    const delta = value - from;
    if (Math.abs(delta) < 1e-4) {
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 4);
      setDisplay(from + delta * eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
        setDisplay(value);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      prevRef.current = value;
    };
  }, [value, durationMs, prefersReduced]);

  const formatted = display.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

interface HoverSurfaceProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  lift?: number;
}

/**
 * Tactile elevated container with restrained micro-lift on hover and light/dark token surfaces.
 */
export function HoverSurface({ children, className = "", onClick, lift = -2 }: HoverSurfaceProps) {
  const prefersReduced = usePrefersReducedMotion();

  if (prefersReduced) {
    return (
      <div
        onClick={onClick}
        className={`rounded-2xl border border-[#E3E9E3] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] transition-colors ${className}`}
      >
        {children}
      </div>
    );
  }

  return (
    <motion.div
      onClick={onClick}
      whileHover={{ y: lift }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={[
        "rounded-2xl border border-[#E3E9E3] dark:border-[#2A3A30] bg-white dark:bg-[#17211B]",
        "shadow-[0_1px_2px_rgba(23,35,29,0.04)] hover:shadow-[0_10px_28px_-6px_rgba(20,92,59,0.14)]",
        "dark:hover:shadow-[0_10px_28px_-6px_rgba(0,0,0,0.48)] transition-[border-color,box-shadow] duration-200",
        className,
      ].join(" ")}
    >
      {children}
    </motion.div>
  );
}

interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  darkSurface?: boolean;
  tilt?: boolean;
  onClick?: () => void;
}

/**
 * Linear/Vercel-inspired interactive Spotlight Card with cursor-tracking radial aura
 * and subtle spring 3D tilt (respects prefers-reduced-motion cleanly).
 */
export function SpotlightCard({
  children,
  className = "",
  darkSurface = false,
  tilt = false,
  onClick,
}: SpotlightCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const prefersReduced = usePrefersReducedMotion();
  const { isDark } = useOptionalTheme();
  const [hovered, setHovered] = useState(false);

  const mouseX = useMotionValue(-999);
  const mouseY = useMotionValue(-999);
  const rawRotX = useMotionValue(0);
  const rawRotY = useMotionValue(0);
  const rotX = useSpring(rawRotX, { stiffness: 280, damping: 28 });
  const rotY = useSpring(rawRotY, { stiffness: 280, damping: 28 });

  const spotlightBg = useMotionTemplate`radial-gradient(340px circle at ${mouseX}px ${mouseY}px, ${
    darkSurface || isDark ? "rgba(69, 185, 130, 0.16)" : "rgba(28, 149, 100, 0.10)"
  }, transparent 75%)`;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReduced || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    mouseX.set(lx);
    mouseY.set(ly);
    if (tilt && rect.width > 0 && rect.height > 0) {
      const cx = (lx / rect.width - 0.5) * 2;
      const cy = (ly / rect.height - 0.5) * 2;
      rawRotX.set(cy * -2.6);
      rawRotY.set(cx * 2.6);
    }
  };

  const handleMouseLeave = () => {
    setHovered(false);
    rawRotX.set(0);
    rawRotY.set(0);
  };

  const baseClass = darkSurface
    ? "bg-gradient-to-br from-[#0B3023] via-[#0E3F2D] to-[#13533B] border-[#1B5B44] text-white"
    : "bg-white dark:bg-[#17211B] border-[#E3E9E3] dark:border-[#2A3A30] hover:border-[#A7CFC0] dark:hover:border-[#3A5A48]";

  return (
    <motion.div
      ref={cardRef}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={
        prefersReduced || !tilt
          ? undefined
          : {
              rotateX: rotX,
              rotateY: rotY,
              transformPerspective: 900,
            }
      }
      whileHover={prefersReduced ? undefined : { y: -2 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={`group relative overflow-hidden rounded-2xl border shadow-card hover:shadow-[0_14px_34px_-10px_rgba(15,81,50,0.18)] dark:hover:shadow-[0_16px_38px_-10px_rgba(0,0,0,0.55)] transition-[border-color,box-shadow] duration-200 ${baseClass} ${className}`}
    >
      {!prefersReduced && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: hovered ? 1 : 0,
            background: spotlightBg,
          }}
        />
      )}
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
}

export interface MotionButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
}

export function MotionButton({
  children,
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  ...rest
}: MotionButtonProps) {
  const variantStyles = {
    primary:
      "bg-[#145C3B] dark:bg-[#45B982] text-white dark:text-[#101713] hover:bg-[#0F472D] dark:hover:bg-[#3AA773] shadow-sm",
    secondary:
      "bg-white dark:bg-[#17211B] text-[#17231D] dark:text-[#F0F5F1] border border-[#E3E9E3] dark:border-[#2A3A30] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23]",
    ghost:
      "bg-transparent text-[#145C3B] dark:text-[#45B982] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23]",
  };
  const sizeStyles = {
    sm: "px-3 py-1.5 text-xs rounded-lg",
    md: "px-4 py-2 text-sm rounded-lg",
    lg: "px-5 py-2.5 text-sm rounded-xl",
  };

  return (
    <button
      type={type}
      className={[
        "inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150",
        "active:scale-[0.97] hover:-translate-y-[0.5px] disabled:opacity-50 disabled:pointer-events-none",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1C9564] dark:focus-visible:ring-[#45B982]",
        variantStyles[variant],
        sizeStyles[size],
        className,
      ].join(" ")}
      {...rest}
    >
      {children}
    </button>
  );
}

export { usePrefersReducedMotion, useInView } from "../../hooks/useMotion";
