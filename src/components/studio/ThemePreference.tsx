"use client";

import { useEffect } from "react";
import type { ThemeChoice } from "../../lib/domain/organization";

export function ThemePreference({ theme }: { theme: ThemeChoice }) {
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return null;
}
