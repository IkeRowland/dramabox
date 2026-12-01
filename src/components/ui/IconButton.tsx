import type { ButtonHTMLAttributes } from "react";

export function IconButton({
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`inline-flex size-9 items-center justify-center rounded-full text-text transition-colors hover:bg-raised-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60 ${className}`}
      {...props}
    />
  );
}
