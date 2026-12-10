import React, { useId } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "../../context/ThemeContext";

interface HatchedBarChartProps {
  data: any[];
  xKey: string;
  yKey: string;
  seriesName?: string;
  baseColor?: string;
  hatchAccent?: string;
  peakLabelSuffix?: string;
}

/**
 * Recharts BarChart featuring Arcedia's two-tone capsule bars:
 * diagonal hatched lower body + separated solid rounded top cap + peak pill callout.
 */
export const HatchedBarChart: React.FC<HatchedBarChartProps> = ({
  data,
  xKey,
  yKey,
  seriesName = "Value",
  baseColor = "#16865B",
  peakLabelSuffix = "Peak",
}) => {
  const uid = useId().replace(/:/g, "");
  const patternId = `cn-stripe-${uid}`;
  const peakPatternId = `cn-stripe-peak-${uid}`;
  const { isDark } = useTheme();

  const peakVal = data.reduce((mx, row) => Math.max(mx, Number(row?.[yKey] ?? 0)), -Infinity);

  const renderCapsuleShape = (props: any): React.ReactElement => {
    const { x, y, width, height, payload } = props;
    const h = Number(height || 0);
    if (h <= 0) return <g />;

    const val = Number(payload?.[yKey] ?? 0);
    const isPeak = val === peakVal && peakVal > 0;
    const w = Math.min(34, Math.max(16, Number(width || 24)));
    const bx = Number(x) + (Number(width) - w) / 2;
    const by = Number(y);

    if (h < 14) {
      return (
        <rect
          x={bx}
          y={by}
          width={w}
          height={h}
          rx={6}
          fill={isPeak ? "#0F5132" : isDark ? "#45B982" : baseColor}
        />
      );
    }

    const gap = 3;
    const capH = Math.max(10, Math.min(h * 0.42, 34));
    const baseH = Math.max(6, h - capH - gap);
    const baseY = by + capH + gap;

    return (
      <g>
        {/* Hatched lower segment */}
        <rect
          x={bx}
          y={baseY}
          width={w}
          height={baseH}
          rx={7}
          fill={isPeak ? `url(#${peakPatternId})` : `url(#${patternId})`}
        />
        {/* Solid rounded emerald cap */}
        <rect
          x={bx}
          y={by}
          width={w}
          height={capH}
          rx={7}
          fill={isPeak ? (isDark ? "#6EE7B7" : "#0F5132") : isDark ? "#45B982" : baseColor}
        />
      </g>
    );
  };

  const renderPeakCallout = (props: any) => {
    const { x, y, width, value } = props;
    if (Number(value) !== peakVal || peakVal <= 0) return null;
    const cx = Number(x) + Number(width) / 2;
    const cy = Math.max(18, Number(y) - 8);
    const pillText = `${value} ${peakLabelSuffix}`.trim();
    const pillW = Math.max(52, pillText.length * 6.5);
    return (
      <g className="pointer-events-none">
        <rect
          x={cx - pillW / 2}
          y={cy - 15}
          width={pillW}
          height={18}
          rx={9}
          fill={isDark ? "#C8F169" : "#0F5132"}
        />
        <text
          x={cx}
          y={cy - 3}
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="800"
          fill={isDark ? "#101713" : "#C8F169"}
        >
          {pillText}
        </text>
      </g>
    );
  };

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 24, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <pattern id={patternId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
            <rect width="7" height="7" fill={isDark ? "#182921" : "#EDF5F0"} />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="7"
              stroke={isDark ? "#337557" : "#8CC9AC"}
              strokeWidth="2.8"
            />
          </pattern>
          <pattern id={peakPatternId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
            <rect width="7" height="7" fill={isDark ? "#1B3629" : "#DCF0E4"} />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="7"
              stroke={isDark ? "#45B982" : "#16865B"}
              strokeWidth="3.2"
            />
          </pattern>
        </defs>
        <CartesianGrid
          strokeDasharray="3 3"
          stroke={isDark ? "#24342B" : "#E4EAE6"}
          vertical={false}
        />
        <XAxis
          dataKey={xKey}
          tick={{ fontSize: 11, fill: isDark ? "#A0B0A5" : "#586962" }}
          axisLine={{ stroke: isDark ? "#2A3A30" : "#DCE4DE" }}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: isDark ? "#A0B0A5" : "#586962" }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          cursor={{ fill: isDark ? "#1E2B23" : "#E9F5EF", opacity: 0.45 }}
          contentStyle={{
            backgroundColor: "#17211C",
            borderColor: "#16865B",
            borderRadius: "12px",
            color: "#FFFFFF",
            fontSize: "12px",
          }}
          itemStyle={{ color: "#C8F169", fontWeight: 700 }}
        />
        <Bar dataKey={yKey} name={seriesName} shape={renderCapsuleShape} maxBarSize={42}>
          <LabelList dataKey={yKey} content={renderPeakCallout} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
};
