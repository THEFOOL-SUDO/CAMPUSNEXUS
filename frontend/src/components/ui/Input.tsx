import React, { useId } from "react";

interface BaseFieldProps {
  label?: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
}

export interface InputProps
  extends BaseFieldProps,
    React.InputHTMLAttributes<HTMLInputElement> {
  leftIcon?: React.ReactNode;
}

export interface SelectProps
  extends BaseFieldProps,
    React.SelectHTMLAttributes<HTMLSelectElement> {}

export interface TextareaProps
  extends BaseFieldProps,
    React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

const fieldBaseClass =
  "w-full rounded-lg border border-[#E3E9E3] dark:border-[#2A3A30] bg-white dark:bg-[#17211B] text-[#17231D] dark:text-[#F0F5F1] placeholder:text-[#68756C]/70 dark:placeholder:text-[#A0B0A5]/60 text-sm transition-colors duration-150 focus:outline-none focus:border-[#145C3B] dark:focus:border-[#45B982] focus:ring-2 focus:ring-[#1C9564]/20 dark:focus:ring-[#45B982]/25 disabled:opacity-55 disabled:cursor-not-allowed";

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, leftIcon, className = "", containerClassName = "", id, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div className={`space-y-1.5 ${containerClassName}`}>
      {label && (
        <label
          htmlFor={inputId}
          className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[#68756C] dark:text-[#A0B0A5]"
        >
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#68756C] dark:text-[#A0B0A5]">
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? "true" : undefined}
          className={[
            fieldBaseClass,
            "px-3 py-2",
            leftIcon ? "pl-9" : "",
            error ? "border-[#D94F4F] focus:border-[#D94F4F] focus:ring-[#D94F4F]/20" : "",
            className,
          ].join(" ")}
          {...rest}
        />
      </div>
      {error ? (
        <p className="text-xs font-medium text-[#D94F4F]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#68756C] dark:text-[#A0B0A5]">{hint}</p>
      ) : null}
    </div>
  );
});

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, className = "", containerClassName = "", id, children, ...rest },
  ref
) {
  const autoId = useId();
  const selectId = id ?? autoId;

  return (
    <div className={`space-y-1.5 ${containerClassName}`}>
      {label && (
        <label
          htmlFor={selectId}
          className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[#68756C] dark:text-[#A0B0A5]"
        >
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={selectId}
        aria-invalid={error ? "true" : undefined}
        className={[
          fieldBaseClass,
          "px-3 py-2",
          error ? "border-[#D94F4F] focus:border-[#D94F4F] focus:ring-[#D94F4F]/20" : "",
          className,
        ].join(" ")}
        {...rest}
      >
        {children}
      </select>
      {error ? (
        <p className="text-xs font-medium text-[#D94F4F]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#68756C] dark:text-[#A0B0A5]">{hint}</p>
      ) : null}
    </div>
  );
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, className = "", containerClassName = "", id, ...rest },
  ref
) {
  const autoId = useId();
  const textareaId = id ?? autoId;

  return (
    <div className={`space-y-1.5 ${containerClassName}`}>
      {label && (
        <label
          htmlFor={textareaId}
          className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[#68756C] dark:text-[#A0B0A5]"
        >
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        id={textareaId}
        aria-invalid={error ? "true" : undefined}
        className={[
          fieldBaseClass,
          "px-3 py-2",
          error ? "border-[#D94F4F] focus:border-[#D94F4F] focus:ring-[#D94F4F]/20" : "",
          className,
        ].join(" ")}
        {...rest}
      />
      {error ? (
        <p className="text-xs font-medium text-[#D94F4F]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#68756C] dark:text-[#A0B0A5]">{hint}</p>
      ) : null}
    </div>
  );
});
