import type { ButtonHTMLAttributes } from "react";

export function SecondaryButton({
  className = "",
  type = "button",
  tone = "default",
  size = "default",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "default" | "accent";
  size?: "default" | "compact";
}) {
  const color = tone === "accent" ? "text-accent" : "text-text";
  const scale = size === "compact" ? "h-[30px] px-3 text-xs" : "h-9 px-4 text-sm";
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-pill bg-raised-3 font-medium ${color} ${scale} transition-colors hover:bg-raised-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      {...props}
    />
  );
}
