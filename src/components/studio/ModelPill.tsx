"use client";

import { useEffect, useId, useRef, useState } from "react";
import { pillFace } from "../../lib/models/rules";
import { modelMenuRows } from "../../lib/studio/frame";
import { ChevronDownIcon } from "./icons";

export function ModelPill({
  kind,
  draftName,
  finalName,
}: {
  kind: "Text" | "Image" | "Video";
  draftName: string | null;
  finalName: string | null;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const placeholder = modelMenuRows[0];
  const value = pillFace(draftName, finalName, placeholder);
  const menuRows = [
    { id: "draft", tier: "Draft", name: draftName?.trim() ? draftName.trim() : placeholder },
    { id: "final", tier: "Final", name: finalName?.trim() ? finalName.trim() : placeholder },
  ];

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-8 items-center gap-2 rounded-pill border border-border bg-raised px-3 text-xs text-text hover:bg-raised-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className="text-text-muted">{kind}</span>
        <span className="font-medium">{value}</span>
        <ChevronDownIcon />
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={`${kind} model`}
          className="absolute top-full left-0 z-30 mt-1 min-w-full rounded-control border border-border bg-raised p-1 shadow-card"
        >
          {menuRows.map((row) => (
            <button
              key={row.id}
              type="button"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center justify-between gap-3 rounded-small px-3 py-2 text-left text-sm text-text hover:bg-raised-2"
            >
              <span className="text-text-muted">{row.tier}</span>
              <span>{row.name}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
