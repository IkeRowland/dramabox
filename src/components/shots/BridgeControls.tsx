"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { SecondaryButton } from "../ui/SecondaryButton";

function messageFrom(error: unknown): string {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") return body.message;
  }
  return "Check the text and try again.";
}

export function AddBridgeButton({
  episodeId,
  afterShotId,
}: {
  episodeId: string;
  afterShotId: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function confirm() {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      await api(`/api/episodes/${episodeId}/bridge`, {
        method: "POST",
        body: JSON.stringify({ afterShotId }),
      });
      router.refresh();
    } catch (error) {
      setMessage(messageFrom(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 border-t border-border px-3 py-2">
      <SecondaryButton size="compact" disabled={pending} onClick={() => void confirm()}>
        Add a bridge
      </SecondaryButton>
      {message !== "" ? <span className="text-xs text-danger">{message}</span> : null}
    </div>
  );
}

export function DeleteBridgeButton({ episodeId, shotId }: { episodeId: string; shotId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function remove() {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      await api(`/api/episodes/${episodeId}/bridge`, {
        method: "DELETE",
        body: JSON.stringify({ shotId }),
      });
      router.refresh();
    } catch (error) {
      setMessage(messageFrom(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <SecondaryButton size="compact" disabled={pending} onClick={() => void remove()}>
        Delete
      </SecondaryButton>
      {message !== "" ? <span className="max-w-32 text-xs text-danger">{message}</span> : null}
    </span>
  );
}
