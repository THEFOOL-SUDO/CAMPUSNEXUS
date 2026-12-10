import React from "react";

export interface ProgressIndicatorProps {
  value: number;
  max?: number;
  label?: string;
  showValue?: boolean;
  tone?: "emerald" | "forest" | "amber" | "danger" | "blue";
  size?: "sm" | "md";
  hatched?: boolean;
  className?: string;
}

const toneFills: Record<NonNullable<ProgressIndicatorProps["tone"]>, string> = {
  emerald: "bg-[#1C9564] dark:bg-[#45B982]",
  forest: "bg-[#145C3B] dark:bg-[#45B982]",
  amber: "bg-[#D99B32]",
  danger: "bg-[#D94F4F]",
  blue: "bg-[#3B82F6]",
};

export function ProgressIndicator({
  value,
  max = 100,
  label,
  showValue = false,
  tone = "emerald",
  size = "md",
  hatched = false,
  className = "",
}: ProgressIndicatorProps) {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));

  return (
    <div className={`space-y-1.5 ${className}`}>
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          {label && (
            <span className="font-medium text-[#17231D] dark:text-[#F0F5F1] truncate">{label}</span>
          )}
          {showValue && (
            <span className="font-semibold tabular-nums text-[#68756C] dark:text-[#A0B0A5] shrink-0">
              {pct}%
            </span>
          )}
        </div>
      )}
      <div
        role="progressbar"
        aria-label={label ?? "Progress"}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.round(value)}
        className={[
          "w-full overflow-hidden rounded-full bg-[#F0F3EF] dark:bg-[#1E2B23] border border-[#E3E9E3] dark:border-[#2A3A30]",
          size === "sm" ? "h-1.5" : "h-2.5",
        ].join(" ")}
      >
        <div
          className={[
            "h-full rounded-full transition-[width] duration-500 ease-out",
            toneFills[tone],
            hatched ? "nexus-hatched-bar" : "",
          ].join(" ")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
