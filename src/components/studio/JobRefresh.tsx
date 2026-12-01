"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { jobPollIntervalMs } from "../../lib/studio/frame";

export function JobRefresh() {
  const router = useRouter();

  useEffect(() => {
    const timer = window.setInterval(() => {
      router.refresh();
    }, jobPollIntervalMs);
    return () => window.clearInterval(timer);
  }, [router]);

  return null;
}
