import React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { IconButton } from "./IconButton";

interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
}

export function ThemeToggle({ className = "", showLabel = false }: ThemeToggleProps) {
  const { theme, isDark, toggleTheme } = useTheme();

  if (showLabel) {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
        data-testid="theme-toggle"
        className={[
          "inline-flex items-center gap-2 rounded-lg border border-[#E3E9E3] dark:border-[#2A3A30]",
          "bg-white dark:bg-[#17211B] px-3 py-1.5 text-xs font-semibold text-[#17231D] dark:text-[#F0F5F1]",
          "hover:bg-[#F0F3EF] dark:hover:bg-[#1E2B23] transition-colors",
          className,
        ].join(" ")}
      >
        {isDark ? (
          <Sun className="h-3.5 w-3.5 text-[#45B982]" />
        ) : (
          <Moon className="h-3.5 w-3.5 text-[#145C3B]" />
        )}
        <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
      </button>
    );
  }

  return (
    <IconButton
      label={`Switch to ${isDark ? "light" : "dark"} mode`}
      variant="outline"
      size="md"
      onClick={toggleTheme}
      data-testid="theme-toggle"
      className={className}
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-[#45B982] transition-transform duration-200 rotate-0" />
      ) : (
        <Moon className="h-4 w-4 text-[#145C3B] transition-transform duration-200 rotate-0" />
      )}
    </IconButton>
  );
}
