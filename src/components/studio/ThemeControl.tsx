"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import type { ThemeChoice } from "../../lib/domain/organization";
import { IconButton } from "../ui/IconButton";

type ThemeActionState = { message: string } | null;

type SetTheme = (previous: ThemeActionState, formData: FormData) => Promise<ThemeActionState>;

const choices: Array<{ value: ThemeChoice; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

function SunIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M3.2 12.8l1.1-1.1M11.7 4.3l1.1-1.1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M10.5 2.2A5.5 5.5 0 1 0 13.8 10 4.2 4.2 0 0 1 10.5 2.2Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MonitorIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6 13.5h4M8 10.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function ThemeGlyph({ theme }: { theme: ThemeChoice }) {
  if (theme === "light") return <SunIcon />;
  if (theme === "dark") return <MoonIcon />;
  return <MonitorIcon />;
}

function applyTheme(theme: ThemeChoice) {
  document.documentElement.dataset.theme = theme;
}

export function ThemeControl({ theme, setTheme }: { theme: ThemeChoice | null; setTheme: SetTheme }) {
  const saved: ThemeChoice = theme ?? "system";
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [override, setOverride] = useState<ThemeChoice | null>(null);
  const picked = override ?? saved;
  const [state, action, pending] = useActionState(
    async (previous: ThemeActionState, formData: FormData) => {
      const result = await setTheme(previous, formData);
      setOpen(false);
      if (result?.message) {
        setOverride(null);
        applyTheme(saved);
      }
      return result;
    },
    null,
  );

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <IconButton
        aria-label="Theme"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <ThemeGlyph theme={picked} />
      </IconButton>
      <form
        id={menuId}
        action={action}
        role="menu"
        aria-label="Theme"
        hidden={!open}
        className="absolute right-0 top-11 z-30 w-40 rounded-control border border-border bg-raised p-1 shadow-card"
      >
        {choices.map((choice) => {
          const selected = picked === choice.value;
          return (
            <button
              key={choice.value}
              type="submit"
              name="theme"
              value={choice.value}
              role="menuitemradio"
              aria-checked={selected}
              disabled={pending}
              onClick={() => {
                setOverride(choice.value);
                applyTheme(choice.value);
              }}
              className={`flex h-9 w-full items-center rounded-control px-3 text-left text-sm ${selected ? "bg-raised-3 text-text" : "text-text-muted"} disabled:opacity-60`}
            >
              {pending && selected ? "Saving…" : choice.label}
            </button>
          );
        })}
      </form>
      {state?.message && !open ? (
        <p role="alert" className="absolute right-0 top-11 z-30 w-56 rounded-control border border-border bg-raised px-3 py-2 text-xs text-danger">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
