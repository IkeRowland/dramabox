"use client";

import { useEffect, useState } from "react";
import {
  grokApiBalanceLabel,
  grokBalancePollMs,
  studioGrokBalanceLabel,
} from "../../lib/organizations/grok-balance-label";

function finiteUsd(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function GrokBalanceLabel({
  initialUsd,
  variant,
}: {
  initialUsd: number | null;
  variant: "studio" | "settings";
}) {
  const [polledUsd, setPolledUsd] = useState<number | null>(null);
  const [polledFor, setPolledFor] = useState(initialUsd);
  if (polledFor !== initialUsd) {
    setPolledFor(initialUsd);
    setPolledUsd(null);
  }
  const usd = polledUsd ?? initialUsd;

  useEffect(() => {
    let stopped = false;

    async function load() {
      if (document.visibilityState === "hidden") return;
      try {
        const response = await fetch("/api/grok/balance", { cache: "no-store" });
        if (!response.ok) return;
        const body: unknown = await response.json();
        if (stopped || !body || typeof body !== "object" || !("usd" in body)) return;
        const next = finiteUsd((body as { usd: unknown }).usd);
        if (next !== null) setPolledUsd(next);
      } catch {
        return;
      }
    }

    void load();
    const timer = window.setInterval(() => {
      void load();
    }, grokBalancePollMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (variant === "settings") {
    if (usd === null) return null;
    return <p className="text-sm text-text">{grokApiBalanceLabel(usd)}</p>;
  }

  return (
    <span className="shrink-0 rounded-pill bg-raised-3 px-2.5 py-1 text-xs font-medium text-text">
      {usd === null ? "Grok Bal: —" : studioGrokBalanceLabel(usd)}
    </span>
  );
}
