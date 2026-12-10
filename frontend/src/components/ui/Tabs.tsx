import React from "react";
import { motion } from "framer-motion";

export interface TabOption {
  id: string;
  label: string;
  badge?: string | number;
  icon?: React.ReactNode;
}

export const Tabs: React.FC<{
  tabs: TabOption[];
  activeId: string;
  onChange: (id: string) => void;
  layoutId?: string;
  className?: string;
}> = ({ tabs, activeId, onChange, layoutId = "campus-tabs", className = "" }) => (
  <div
    role="tablist"
    className={`flex items-center gap-1 border-b border-[#DCE4DE] dark:border-[#2A3A30] overflow-x-auto ${className}`}
  >
    {tabs.map((tab) => {
      const active = tab.id === activeId;
      return (
        <button
          key={tab.id}
          role="tab"
          aria-selected={active}
          type="button"
          onClick={() => onChange(tab.id)}
          className={`relative px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
            active
              ? "text-[#0F5132] dark:text-[#45B982]"
              : "text-[#586962] dark:text-[#A0B0A5] hover:text-[#17211C] dark:hover:text-[#F0F5F1]"
          }`}
        >
          {tab.icon}
          <span>{tab.label}</span>
          {tab.badge !== undefined && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#EFF3F0] dark:bg-[#1E2B23] text-[10px] tabular-nums text-[#42524B] dark:text-[#A0B0A5]">
              {tab.badge}
            </span>
          )}
          {active && (
            <motion.span
              layoutId={layoutId}
              className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#0F5132] dark:bg-[#45B982]"
              transition={{ type: "spring", stiffness: 450, damping: 35 }}
            />
          )}
        </button>
      );
    })}
  </div>
);

export const SegmentedControl: React.FC<{
  options: { id: string; label: string; icon?: React.ReactNode }[];
  value: string;
  onChange: (id: string) => void;
  layoutId?: string;
  className?: string;
}> = ({ options, value, onChange, layoutId = "campus-seg", className = "" }) => (
  <div
    role="radiogroup"
    className={`inline-flex items-center gap-1 bg-[#F1F5F2] dark:bg-[#101713] p-1 rounded-lg border border-[#DCE4DE] dark:border-[#2A3A30] ${className}`}
  >
    {options.map((opt) => {
      const active = opt.id === value;
      return (
        <button
          key={opt.id}
          type="button"
          role="radio"
          aria-checked={active}
          onClick={() => onChange(opt.id)}
          className={`relative px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
            active
              ? "text-white"
              : "text-[#586962] dark:text-[#A0B0A5] hover:text-[#17211C] dark:hover:text-[#F0F5F1]"
          }`}
        >
          {active && (
            <motion.span
              layoutId={layoutId}
              className="absolute inset-0 rounded-md bg-[#0F5132] shadow-sm"
              transition={{ type: "spring", stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5">
            {opt.icon}
            {opt.label}
          </span>
        </button>
      );
    })}
  </div>
);
