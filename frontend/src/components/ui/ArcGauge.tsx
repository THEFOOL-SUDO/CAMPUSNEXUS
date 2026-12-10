import React from "react";
import { useTheme } from "../../context/ThemeContext";

interface ArcGaugeProps {
  value: number;
  label: string;
  sublabel?: string;
  badgeText?: string;
}

const TOTAL_SEGMENTS = 22;

/**
 * 22-segment stepped radial Brick Arc Gauge modeled on the Arcedia reference UI.
 * Displays discrete emerald gradient ticks with tabular-nums metric readout.
 */
export const ArcGauge: React.FC<ArcGaugeProps> = ({
  value,
  label,
  sublabel,
  badgeText,
}) => {
  const { isDark } = useTheme();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const activeCount = Math.round((clamped / 100) * TOTAL_SEGMENTS);

  const cx = 100;
  const cy = 96;
  const midRadius = 74;

  // Compute stepped emerald palette for each active radial tick
  const getSegmentColor = (idx: number) => {
    if (idx >= activeCount) {
      return isDark ? "#233329" : "#E6EEE9";
    }
    const ratio = idx / Math.max(1, TOTAL_SEGMENTS - 1);
    if (ratio < 0.25) return isDark ? "#1E744F" : "#0A3622";
    if (ratio < 0.55) return isDark ? "#2EA06C" : "#146B47";
    if (ratio < 0.8) return isDark ? "#45B982" : "#229665";
    return isDark ? "#7EE2B2" : "#71C79D";
  };

  return (
    <div className="flex flex-col items-center justify-center py-2">
      {badgeText && (
        <div className="mb-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8F6EE] dark:bg-[#1E2E26] border border-[#C6E4D3] dark:border-[#2A3E33] text-[11px] font-semibold text-[#145C3B] dark:text-[#6EE7B7]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#1C9564] dark:bg-[#45B982]" />
          {badgeText}
        </div>
      )}

      <div className="relative w-[200px] h-[114px]">
        <svg
          viewBox="0 0 200 114"
          className="w-full h-full overflow-visible"
          role="img"
          aria-label={`${label}: ${clamped.toFixed(1)}%`}
        >
          {Array.from({ length: TOTAL_SEGMENTS }).map((_, i) => {
            // Angle spans -180deg (left) to 0deg (right)
            const deg = -180 + (i / (TOTAL_SEGMENTS - 1)) * 180;
            const rad = (deg * Math.PI) / 180;
            const x = cx + midRadius * Math.cos(rad);
            const y = cy + midRadius * Math.sin(rad);
            const rotDeg = deg + 90;

            return (
              <rect
                key={i}
                x={x - 3.6}
                y={y - 10}
                width={7.2}
                height={20}
                rx={2.5}
                transform={`rotate(${rotDeg} ${x} ${y})`}
                fill={getSegmentColor(i)}
                className="transition-colors duration-300"
              />
            );
          })}
        </svg>

        <div className="absolute inset-x-0 bottom-2 flex flex-col items-center text-center">
          <span className="text-2xl sm:text-[26px] font-extrabold text-[#111E18] dark:text-[#F0F5F1] tabular-nums tracking-tight leading-none">
            {clamped.toFixed(1)}%
          </span>
          <span className="text-[11px] font-medium text-[#586962] dark:text-[#A0B0A5] mt-1">{label}</span>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-4 text-[11px] text-[#586962] dark:text-[#A0B0A5]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#145C3B] dark:bg-[#45B982]" />
          Optimal Fit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#C8DFD1] dark:bg-[#233329]" />
          {sublabel || "Slack"}
        </span>
      </div>
    </div>
  );
};
