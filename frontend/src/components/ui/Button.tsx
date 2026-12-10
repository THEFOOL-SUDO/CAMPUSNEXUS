import React from "react";
import { Loader2 } from "lucide-react";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "lime";
type Size = "sm" | "md" | "lg";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  shimmer?: boolean;
  icon?: React.ReactNode;
}

const variantStyles: Record<Variant, string> = {
  primary:
    "bg-[#0F5132] text-white hover:bg-[#16865B] dark:bg-[#1C9564] dark:hover:bg-[#16865B] border border-transparent shadow-sm active:scale-[0.98]",
  secondary:
    "bg-[#16865B] text-white hover:bg-[#0F5132] border border-transparent shadow-sm active:scale-[0.98]",
  outline:
    "bg-white dark:bg-[#17211B] text-[#17211C] dark:text-[#F0F5F1] hover:bg-[#F3F6F4] dark:hover:bg-[#1E2B23] border border-[#DCE4DE] dark:border-[#2A3A30] active:scale-[0.98]",
  ghost:
    "bg-transparent text-[#3D4F49] dark:text-[#A0B0A5] hover:bg-[#E9F5EF] dark:hover:bg-[#1E2B23] hover:text-[#0F5132] dark:hover:text-[#45B982] border border-transparent",
  danger:
    "bg-[#C93B3B] text-white hover:bg-[#A62D2D] border border-transparent shadow-sm active:scale-[0.98]",
  lime:
    "bg-[#C8F169] text-[#0F492F] hover:bg-[#B7E94D] border border-[#A6D639] font-bold shadow-md active:scale-[0.98]",
};

const sizeStyles: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-9 px-4 text-sm gap-2",
  lg: "h-11 px-5 text-sm gap-2",
};

export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  loading = false,
  shimmer = false,
  icon,
  children,
  disabled,
  className = "",
  ...rest
}) => (
  <button
    disabled={disabled || loading}
    className={`relative overflow-hidden inline-flex items-center justify-center rounded-lg font-semibold transition-all duration-150 hover:-translate-y-[0.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16865B]/50 disabled:opacity-50 disabled:cursor-not-allowed ${variantStyles[variant]} ${sizeStyles[size]} ${
      shimmer ? "nexus-shimmer" : ""
    } ${className}`}
    {...rest}
  >
    {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : icon}
    <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
  </button>
);
