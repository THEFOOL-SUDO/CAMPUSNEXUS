import React from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export const Breadcrumbs: React.FC<{ items: BreadcrumbItem[]; className?: string }> = ({
  items,
  className = "",
}) => (
  <nav aria-label="Breadcrumb" className={`flex items-center gap-1.5 text-xs text-[#586962] ${className}`}>
    {items.map((item, idx) => {
      const isLast = idx === items.length - 1;
      return (
        <React.Fragment key={`${item.label}-${idx}`}>
          {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#9AA8A1] shrink-0" />}
          {item.to && !isLast ? (
            <Link to={item.to} className="hover:text-[#0F5132] transition-colors truncate">
              {item.label}
            </Link>
          ) : (
            <span className={`truncate ${isLast ? "font-semibold text-[#17211C]" : ""}`}>
              {item.label}
            </span>
          )}
        </React.Fragment>
      );
    })}
  </nav>
);
