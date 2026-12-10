import React from "react";

export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ title, description, action, className = "" }) => (
  <div className={`flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-3.5 ${className}`}>
    <div>
      <h2 className="text-sm font-semibold text-[#17211C] tracking-tight">{title}</h2>
      {description && <p className="text-xs text-[#586962] mt-0.5">{description}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);
