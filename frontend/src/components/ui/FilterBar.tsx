import React from "react";
import { Search, X } from "lucide-react";

export const SearchInput: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}> = ({ value, onChange, placeholder = "Search...", ariaLabel = "Search", className = "" }) => (
  <div className={`relative ${className}`}>
    <Search className="w-4 h-4 text-[#586962] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className="w-full h-9 pl-9 pr-8 rounded-lg border border-[#DCE4DE] bg-white text-xs sm:text-sm text-[#17211C] placeholder:text-[#73847D] focus:outline-none focus:border-[#16865B]"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange("")}
        aria-label="Clear search"
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#586962] hover:text-[#17211C]"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    )}
  </div>
);

export const FilterBar: React.FC<{
  children: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}> = ({ children, right, className = "" }) => (
  <div
    className={`bg-white rounded-xl border border-[#DCE4DE] p-3.5 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-3 ${className}`}
  >
    <div className="flex flex-wrap items-center gap-2.5 flex-1">{children}</div>
    {right && <div className="flex flex-wrap items-center gap-2 shrink-0">{right}</div>}
  </div>
);
