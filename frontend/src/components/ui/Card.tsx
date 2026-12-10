import React from "react";

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  padding?: boolean;
}> = ({ children, className = "", padding = true }) => (
  <div
    className={`bg-white dark:bg-[#17211B] rounded-2xl border border-[#E2EAE4] dark:border-[#2A3A30] shadow-card transition-[border-color,box-shadow] duration-200 hover:border-[#C2D6C8] dark:hover:border-[#3A5243] ${
      padding ? "p-5" : ""
    } ${className}`}
  >
    {children}
  </div>
);

export const CardHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, action, className = "" }) => (
  <div className={`flex items-start justify-between gap-4 mb-4 ${className}`}>
    <div>
      <h3 className="text-sm font-semibold text-[#0F1E1A] dark:text-[#F0F5F1] tracking-tight">{title}</h3>
      {subtitle && <p className="text-xs text-[#5B6D67] dark:text-[#A0B0A5] mt-0.5">{subtitle}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const MetricCard: React.FC<{
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
  accent?: "green" | "blue" | "amber" | "red";
}> = ({ label, value, sublabel, icon, accent = "green" }) => {
  const accentBg = {
    green: "bg-[#E8F5EF] dark:bg-[#1E2E26] text-[#167A55] dark:text-[#45B982]",
    blue: "bg-[#EFF6FF] dark:bg-[#16293D] text-[#3B82F6] dark:text-[#60A5FA]",
    amber: "bg-[#FEF7E8] dark:bg-[#2F2514] text-[#D99B32] dark:text-[#F5B942]",
    red: "bg-[#FEF0F0] dark:bg-[#34191B] text-[#D94F4F] dark:text-[#F87171]",
  }[accent];

  return (
    <Card className="transition-all duration-150 hover:-translate-y-0.5 hover:border-[#B9C8C1]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#5B6D67] dark:text-[#A0B0A5] uppercase tracking-wider truncate">
            {label}
          </p>
          <p className="mt-1.5 text-2xl font-bold text-[#0F1E1A] dark:text-[#F0F5F1] tabular-nums tracking-tight">
            {value}
          </p>
          {sublabel && <p className="mt-1 text-xs text-[#5B6D67] dark:text-[#A0B0A5] truncate">{sublabel}</p>}
        </div>
        {icon && <div className={`p-2.5 rounded-lg shrink-0 ${accentBg}`}>{icon}</div>}
      </div>
    </Card>
  );
};
