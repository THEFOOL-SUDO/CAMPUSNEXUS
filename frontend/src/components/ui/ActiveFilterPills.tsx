import React from "react";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { usePrefersReducedMotion } from "../../hooks/useMotion";

export interface ActiveFilterChip {
  key: string;
  label: string;
  value: string;
  onRemove: () => void;
}

interface ActiveFilterPillsProps {
  chips: ActiveFilterChip[];
  onClearAll?: () => void;
  className?: string;
}

/**
 * Animated removable facet-filter pill strip synchronized with active state/URL filters.
 */
export function ActiveFilterPills({ chips, onClearAll, className = "" }: ActiveFilterPillsProps) {
  const prefersReduced = usePrefersReducedMotion();
  if (chips.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-2 text-xs ${className}`} aria-label="Active filters">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#68756C] dark:text-[#A0B0A5]">
        Active Filters:
      </span>
      <AnimatePresence initial={false}>
        {chips.map((chip) => (
          <motion.span
            key={chip.key}
            layout={!prefersReduced}
            initial={prefersReduced ? false : { opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.14 }}
            className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-[#E9F5EF] dark:bg-[#1E2E26] border border-[#BFE3D2] dark:border-[#2A3E33] text-[#145C3B] dark:text-[#6EE7B7] font-medium"
          >
            <span className="text-[11px] opacity-80">{chip.label}:</span>
            <span className="text-[11px] font-bold">{chip.value}</span>
            <button
              type="button"
              onClick={chip.onRemove}
              aria-label={`Remove ${chip.label} filter`}
              className="p-0.5 rounded-full hover:bg-[#145C3B]/15 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          </motion.span>
        ))}
      </AnimatePresence>
      {onClearAll && chips.length > 1 && (
        <button
          type="button"
          onClick={onClearAll}
          className="text-[11px] font-semibold text-[#586962] dark:text-[#A0B0A5] hover:text-[#145C3B] dark:hover:text-[#45B982] underline ml-1"
        >
          Clear all
        </button>
      )}
    </div>
  );
}
