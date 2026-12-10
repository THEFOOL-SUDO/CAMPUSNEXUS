import React from "react";

type BadgeTone = "green" | "blue" | "amber" | "red" | "neutral" | "emerald" | "lime";

interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
  dot?: boolean;
}

const tones: Record<BadgeTone, string> = {
  green: "bg-[#E8F5EF] text-[#167A55] border-[#BFE3D2]",
  emerald: "bg-[#102D26] text-[#8CE6C0] border-[#1D4E42]",
  lime: "bg-[#C8F169] text-[#0F5132] border-[#A7D83B] font-semibold",
  blue: "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]",
  amber: "bg-[#FEF7E8] text-[#B47814] border-[#F6DDA8]",
  red: "bg-[#FEF0F0] text-[#C53838] border-[#F7C5C5]",
  neutral: "bg-[#EFF3F1] text-[#455751] border-[#DCE3DF]",
};

const dotTones: Record<BadgeTone, string> = {
  green: "bg-[#167A55]",
  emerald: "bg-[#34D399]",
  lime: "bg-[#0F5132]",
  blue: "bg-[#3B82F6]",
  amber: "bg-[#D99B32]",
  red: "bg-[#D94F4F]",
  neutral: "bg-[#6E807A]",
};

export const Badge: React.FC<BadgeProps> = ({
  tone = "neutral",
  children,
  className = "",
  dot = false,
}) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 ${tones[tone]} ${className}`}
  >
    {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotTones[tone]}`} />}
    {children}
  </span>
);

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = (status || "").toUpperCase();
  let tone: BadgeTone = "neutral";
  if (["OPTIMAL", "ACTIVE", "AVAILABLE", "RESOLVED", "VALIDATED", "PASS", "PASSED"].includes(s)) {
    tone = "green";
  } else if (["FEASIBLE", "OCCUPIED", "PROPOSED"].includes(s)) {
    tone = "blue";
  } else if (["OPEN", "DRAFT", "MEDIUM", "HIGH", "PENDING", "ROLLED_BACK"].includes(s)) {
    tone = "amber";
  } else if (["INFEASIBLE", "FAILED", "UNAVAILABLE", "CRITICAL", "ERROR"].includes(s)) {
    tone = "red";
  }
  return (
    <Badge tone={tone} dot>
      {status}
    </Badge>
  );
};
