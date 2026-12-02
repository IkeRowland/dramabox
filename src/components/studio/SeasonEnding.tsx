"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { saveSeasonBoundary } from "../../app/(studio)/episodes/[episodeId]/save-season-boundary";
import { rawAutosaveDelayMs } from "../../lib/script/column";
import { TextField } from "../ui/TextField";

export function SeasonEnding({
  episodeId,
  boundary,
}: {
  episodeId: string;
  boundary: string;
}) {
  const fieldId = useId();
  const [draft, setDraft] = useState(boundary);
  const [saved, setSaved] = useState(boundary);
  const [phase, setPhase] = useState<"idle" | "saving">("idle");
  const [notice, setNotice] = useState("");
  const [, startTransition] = useTransition();
  const status = phase === "saving" ? "Saving" : notice || "Saved";

  useEffect(() => {
    if (draft === saved) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPhase("saving");
      setNotice("");
      startTransition(async () => {
        try {
          const result = await saveSeasonBoundary({ episodeId, boundary: draft });
          if (cancelled) return;
          if ("error" in result) {
            setPhase("idle");
            setNotice(result.error.message);
            return;
          }
          setSaved(result.boundary);
          setDraft((current) => (current === draft ? result.boundary : current));
          setPhase("idle");
          setNotice("");
        } catch {
          if (cancelled) return;
          setPhase("idle");
          setNotice("Check the text and try again.");
        }
      });
    }, rawAutosaveDelayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [draft, episodeId, saved, startTransition]);

  return (
    <div className="flex max-w-xl flex-col gap-2">
      <TextField
        id={fieldId}
        label="Season ending"
        value={draft}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          if (next === saved) {
            setPhase("idle");
            return;
          }
          setPhase("saving");
          setNotice("");
        }}
      />
      {draft === "" ? <p className="text-sm text-text">No season ending yet.</p> : null}
      <p role="status" className="text-sm text-text">
        {status}
      </p>
    </div>
  );
}
