import type { InputHTMLAttributes } from "react";

export function TextField({
  label,
  id,
  className = "",
  ...props
}: {
  label: string;
  id: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label htmlFor={id} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
      {label}
      <input
        {...props}
        id={id}
        className={`h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-accent ${className}`}
      />
    </label>
  );
}
