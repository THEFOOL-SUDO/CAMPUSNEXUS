import React from "react";

type IconButtonVariant = "ghost" | "outline" | "subtle" | "primary";
type IconButtonSize = "sm" | "md" | "lg";

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  active?: boolean;
}

const variantClasses: Record<IconButtonVariant, string> = {
  ghost:
    "bg-transparent text-[#68756C] dark:text-[#A0B0A5] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23] hover:text-[#17231D] dark:hover:text-[#F0F5F1]",
  outline:
    "bg-white dark:bg-[#17211B] border border-[#E3E9E3] dark:border-[#2A3A30] text-[#17231D] dark:text-[#F0F5F1] hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23]",
  subtle:
    "bg-[#F0F3EF] dark:bg-[#1E2B23] text-[#17231D] dark:text-[#F0F5F1] hover:bg-[#E3E9E3] dark:hover:bg-[#2A3A30]",
  primary:
    "bg-[#145C3B] dark:bg-[#45B982] text-white dark:text-[#101713] hover:bg-[#0F472D] dark:hover:bg-[#3AA773]",
};

const sizeClasses: Record<IconButtonSize, string> = {
  sm: "h-8 w-8 rounded-lg",
  md: "h-9 w-9 rounded-lg",
  lg: "h-10 w-10 rounded-xl",
};

/**
 * Accessible square icon button enforcing aria-label, active state, and light/dark tokens.
 */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    variant = "outline",
    size = "md",
    active = false,
    className = "",
    type = "button",
    children,
    ...rest
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={rest.title ?? label}
      aria-pressed={active ? true : undefined}
      className={[
        "inline-flex items-center justify-center shrink-0 transition-all duration-150",
        "active:scale-[0.96] disabled:opacity-45 disabled:pointer-events-none",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1C9564] dark:focus-visible:ring-[#45B982] focus-visible:ring-offset-1",
        variantClasses[variant],
        active ? "ring-1 ring-[#145C3B]/40 dark:ring-[#45B982]/50 bg-[#145C3B]/10 dark:bg-[#45B982]/15 text-[#145C3B] dark:text-[#45B982]" : "",
        sizeClasses[size],
        className,
      ].join(" ")}
      {...rest}
    >
      {children}
    </button>
  );
});
