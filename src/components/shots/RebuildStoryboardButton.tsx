"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { expectedGenerationMs } from "../../lib/jobs/progress";
import { videoActionDisabledSuffix } from "../../lib/shots/production";
import { jobStageLabel } from "../../lib/studio/frame";
import { GenerationProgress } from "../jobs/GenerationProgress";
import { SecondaryButton } from "../ui/SecondaryButton";

function messageFrom(error: unknown): string {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") return body.message;
  }
  return "Check the text and try again.";
}

export function RebuildStoryboardButton({
  episodeId,
  disabled = false,
}: {
  episodeId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const closed = disabled || pending;

  async function start() {
    if (closed) return;
    setPending(true);
    setMessage("");
    try {
      await api(`/api/episodes/${episodeId}/storyboard`, { method: "POST" });
      router.refresh();
    } catch (error) {
      setMessage(messageFrom(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <SecondaryButton
        disabled={closed}
        aria-disabled={closed}
        className={closed ? "cursor-not-allowed" : undefined}
        onClick={() => void start()}
      >
        Rebuild storyboard
        {disabled ? <span className="sr-only">{videoActionDisabledSuffix}</span> : null}
      </SecondaryButton>
      {pending ? (
        <GenerationProgress expectedMs={expectedGenerationMs("storyboard")} label={jobStageLabel("storyboard")} />
      ) : message !== "" ? (
        <span className="max-w-64 text-xs text-danger">{message}</span>
      ) : null}
    </span>
  );
}
