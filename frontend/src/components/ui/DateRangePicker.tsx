import React from "react";
import { CalendarRange } from "lucide-react";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export const DateRangePicker: React.FC<{
  startDay: number;
  endDay: number;
  onChange: (start: number, end: number) => void;
  label?: string;
}> = ({ startDay, endDay, onChange, label = "Active Day Window" }) => (
  <div className="inline-flex items-center gap-2 bg-white border border-[#DCE4DE] rounded-lg px-2.5 h-9 text-xs">
    <CalendarRange className="w-3.5 h-3.5 text-[#0F5132] shrink-0" />
    <span className="text-[#586962] hidden sm:inline">{label}:</span>
    <select
      aria-label="Start working day"
      value={startDay}
      onChange={(e) => {
        const s = Number(e.target.value);
        onChange(s, Math.max(s, endDay));
      }}
      className="bg-transparent font-medium text-[#17211C] focus:outline-none"
    >
      {DAYS.map((d, i) => (
        <option key={d} value={i}>{d.slice(0, 3)}</option>
      ))}
    </select>
    <span className="text-[#9AA8A1]">→</span>
    <select
      aria-label="End working day"
      value={endDay}
      onChange={(e) => {
        const en = Number(e.target.value);
        onChange(Math.min(startDay, en), en);
      }}
      className="bg-transparent font-medium text-[#17211C] focus:outline-none"
    >
      {DAYS.map((d, i) => (
        <option key={d} value={i}>{d.slice(0, 3)}</option>
      ))}
    </select>
  </div>
);
