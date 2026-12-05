"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SecondaryButton } from "../ui/SecondaryButton";

function messageFor(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "error" in error &&
    typeof error.error === "object" &&
    error.error !== null &&
    "message" in error.error &&
    typeof error.error.message === "string" &&
    error.error.message.trim() !== ""
  ) {
    return error.error.message;
  }
  return "The script could not be read. Try again.";
}

export function ContinueWritingButton({ projectId, jobId }: { projectId: string; jobId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onClick() {
    if (pending) return;
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/scripts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      if (!response.ok) {
        setMessage(messageFor(await response.json()));
        setPending(false);
        return;
      }
      router.refresh();
    } catch {
      setMessage("The script could not be read. Try again.");
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <SecondaryButton type="button" onClick={() => void onClick()} disabled={pending}>
        {pending ? "Continuing…" : "Continue writing"}
      </SecondaryButton>
      {message ? (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      ) : null}
    </div>
  );
}
