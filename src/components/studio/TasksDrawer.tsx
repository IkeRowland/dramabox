"use client";

import { useState } from "react";

export function TasksDrawer() {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="text-sm font-medium"
      >
        Tasks
      </button>
      {open ? (
        <div className="absolute left-0 z-10 mt-2 min-w-48 border border-zinc-200 bg-background p-3 dark:border-zinc-800">
          <p className="text-sm">No tasks yet.</p>
        </div>
      ) : null}
    </div>
  );
}
