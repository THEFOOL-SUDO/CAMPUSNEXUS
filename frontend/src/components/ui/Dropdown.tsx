import React, { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export interface DropdownItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  active?: boolean;
}

export const Dropdown: React.FC<{
  label: React.ReactNode;
  items: DropdownItem[];
  align?: "left" | "right";
  buttonClassName?: string;
}> = ({ label, items, align = "right", buttonClassName = "" }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((p) => !p)}
        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#DCE4DE] bg-white text-xs font-medium text-[#17211C] hover:bg-[#F3F6F4] ${buttonClassName}`}
      >
        {label}
        <ChevronDown className="w-3.5 h-3.5 text-[#586962]" />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute ${align === "right" ? "right-0" : "left-0"} mt-1.5 w-64 bg-white rounded-xl border border-[#DCE4DE] shadow-elevated z-50 py-1 overflow-hidden`}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={`w-full text-left px-3.5 py-2 flex items-start gap-2.5 text-xs transition-colors ${
                item.active ? "bg-[#E9F5EF] text-[#0F5132]" : "hover:bg-[#F8FAF8] text-[#17211C]"
              }`}
            >
              {item.icon && <span className="mt-0.5 shrink-0">{item.icon}</span>}
              <div className="min-w-0">
                <div className="font-semibold truncate">{item.label}</div>
                {item.description && (
                  <div className="text-[11px] text-[#586962] truncate">{item.description}</div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
