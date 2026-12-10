import React from "react";

export const MetricDisplay: React.FC<{
  label: string;
  value: string | number;
  detail?: string;
  icon?: React.ReactNode;
  tone?: "emerald" | "blue" | "amber" | "red" | "neutral";
  variant?: "default" | "lime";
  provenance?: string;
}> = ({ label, value, detail, icon, tone = "emerald", variant = "default", provenance }) => {
  const isLime = variant === "lime";

  const iconBubble = isLime
    ? "bg-[#111815] text-[#EAFF5C]"
    : {
        emerald: "bg-[#111815] dark:bg-[#1F342A] text-white dark:text-[#45B982]",
        blue: "bg-[#111815] dark:bg-[#16293D] text-white dark:text-[#60A5FA]",
        amber: "bg-[#111815] dark:bg-[#2F2514] text-white dark:text-[#F5B942]",
        red: "bg-[#991B1B] text-white",
        neutral: "bg-[#111815] dark:bg-[#24332A] text-white",
      }[tone];

  return (
    <div
      className={`rounded-2xl border p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 ${
        isLime
          ? "bg-gradient-to-br from-[#EAFF5C] via-[#DFF64B] to-[#C8F169] border-[#B2D938] text-[#111815] shadow-[0_10px_28px_-10px_rgba(15,81,50,0.3)]"
          : "bg-white dark:bg-[#17211B] border-[#E3E9E3] dark:border-[#2A3A30] shadow-card hover:border-[#B6C8BD] dark:hover:border-[#3A5243]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        {icon && (
          <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 shadow-sm ${iconBubble}`}>
            {icon}
          </div>
        )}
        {provenance && (
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
              isLime
                ? "bg-[#111815] text-[#EAFF5C]"
                : "bg-[#F0F3EF] dark:bg-[#1E2B23] text-[#586962] dark:text-[#A0B0A5] border border-[#E3E9E3] dark:border-[#2A3A30]"
            }`}
          >
            {provenance}
          </span>
        )}
      </div>

      <div
        className={`mt-3 text-xs font-bold tracking-tight ${
          isLime ? "!text-[#145C3B]" : "text-[#586962] dark:text-[#A0B0A5]"
        }`}
      >
        {label}
      </div>

      <div
        className={`mt-1.5 text-2xl sm:text-[26px] font-extrabold tabular-nums tracking-tight leading-none ${
          isLime ? "!text-[#111815]" : "text-[#111E18] dark:text-[#F0F5F1]"
        }`}
      >
        {value}
      </div>

      {detail && (
        <p
          className={`mt-2 text-[11px] leading-snug ${
            isLime ? "!text-[#145C3B] font-semibold" : "text-[#586962] dark:text-[#A0B0A5]"
          }`}
        >
          {detail}
        </p>
      )}
    </div>
  );
};
