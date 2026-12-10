import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

/**
 * Returns true if the user or OS requests reduced motion.
 */
export function usePrefersReducedMotion(): boolean {
  const fmReduced = useReducedMotion();
  const [mqReduced, setMqReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setMqReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setMqReduced(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  return Boolean(fmReduced || mqReduced);
}

export interface UseInViewOptions {
  once?: boolean;
  rootMargin?: string;
  threshold?: number;
}

/**
 * Viewport visibility hook backed by IntersectionObserver with reduced-motion fallback.
 */
export function useInView<T extends HTMLElement = HTMLDivElement>({
  once = true,
  rootMargin = "-40px 0px",
  threshold = 0.08,
}: UseInViewOptions = {}) {
  const ref = useRef<T | null>(null);
  const prefersReduced = usePrefersReducedMotion();
  const [inView, setInView] = useState<boolean>(prefersReduced);

  useEffect(() => {
    if (prefersReduced) {
      setInView(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (once) observer.unobserve(entry.target);
          } else if (!once) {
            setInView(false);
          }
        }
      },
      { rootMargin, threshold }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [once, prefersReduced, rootMargin, threshold]);

  return { ref, inView };
}
