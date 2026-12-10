import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  type: ToastType;
  title: string;
  description?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, "id">) => void;
}

const ToastContext = createContext<ToastContextValue>({ pushToast: () => {} });

export const useToast = () => useContext(ToastContext);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const prefersReduced = usePrefersReducedMotion();

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, "id">) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      const scheduleRemoval = () => {
        window.setTimeout(() => {
          if (pausedRef.current) {
            scheduleRemoval();
          } else {
            setToasts((prev) => prev.filter((t) => t.id !== id));
          }
        }, 4500);
      };
      scheduleRemoval();
    },
    []
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[60] flex flex-col-reverse gap-2 max-w-sm w-full px-3 sm:px-0 pointer-events-none"
      >
        <AnimatePresence initial={false}>
          {toasts.map((t, idx) => {
            const depthFromNewest = toasts.length - 1 - idx;
            const scale = paused ? 1 : Math.max(0.92, 1 - depthFromNewest * 0.035);
            const opacity = paused ? 1 : Math.max(0.8, 1 - depthFromNewest * 0.08);
            const border =
              t.type === "success"
                ? "border-[#BFE3D2] dark:border-[#24523E]"
                : t.type === "error"
                ? "border-[#F7C5C5] dark:border-[#5E292C]"
                : "border-[#BFDBFE] dark:border-[#254566]";
            const Icon =
              t.type === "success" ? CheckCircle2 : t.type === "error" ? AlertCircle : Info;
            const iconColor =
              t.type === "success"
                ? "text-[#167A55] dark:text-[#45B982]"
                : t.type === "error"
                ? "text-[#D94F4F] dark:text-[#F87171]"
                : "text-[#3B82F6] dark:text-[#60A5FA]";

            return (
              <motion.div
                key={t.id}
                layout={!prefersReduced}
                drag={prefersReduced ? false : "x"}
                dragConstraints={{ left: 0, right: 120 }}
                onDragEnd={(_, info) => {
                  if (info.offset.x > 64) dismiss(t.id);
                }}
                initial={prefersReduced ? false : { opacity: 0, y: 24, scale: 0.94 }}
                animate={{ opacity, y: 0, scale }}
                exit={prefersReduced ? undefined : { opacity: 0, x: 64, scale: 0.94 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className={`pointer-events-auto bg-white dark:bg-[#17211B] border ${border} rounded-xl shadow-elevated p-3.5 flex items-start gap-3`}
              >
                <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#0F1E1A] dark:text-[#F0F5F1]">{t.title}</p>
                  {t.description && (
                    <p className="text-xs text-[#5B6D67] dark:text-[#A0B0A5] mt-0.5 leading-snug">
                      {t.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => dismiss(t.id)}
                  className="text-[#5B6D67] dark:text-[#A0B0A5] hover:text-[#0F1E1A] dark:hover:text-white p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};
