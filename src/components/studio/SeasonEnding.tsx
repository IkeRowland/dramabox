"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { saveSeasonBoundary } from "../../app/(studio)/episodes/[episodeId]/save-season-boundary";
import { saveSeasonWorldRules } from "../../app/(studio)/episodes/[episodeId]/save-season-world-rules";
import { rawAutosaveDelayMs } from "../../lib/script/column";
import { TextField } from "../ui/TextField";

export function SeasonEnding({
  episodeId,
  boundary,
  worldRules = "",
}: {
  episodeId: string;
  boundary: string;
  worldRules?: string;
}) {
  const fieldId = useId();
  const rulesId = useId();
  const [draft, setDraft] = useState(boundary);
  const [saved, setSaved] = useState(boundary);
  const [phase, setPhase] = useState<"idle" | "saving">("idle");
  const [notice, setNotice] = useState("");
  const [rulesDraft, setRulesDraft] = useState(worldRules);
  const [rulesSaved, setRulesSaved] = useState(worldRules);
  const [rulesPhase, setRulesPhase] = useState<"idle" | "saving">("idle");
  const [rulesNotice, setRulesNotice] = useState("");
  const [, startTransition] = useTransition();
  const status = phase === "saving" ? "Saving" : notice || "Saved";
  const rulesStatus = rulesPhase === "saving" ? "Saving" : rulesNotice || "Saved";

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

  useEffect(() => {
    if (rulesDraft === rulesSaved) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setRulesPhase("saving");
      setRulesNotice("");
      startTransition(async () => {
        try {
          const result = await saveSeasonWorldRules({ episodeId, worldRules: rulesDraft });
          if (cancelled) return;
          if ("error" in result) {
            setRulesPhase("idle");
            setRulesNotice(result.error.message);
            return;
          }
          setRulesSaved(result.worldRules);
          setRulesDraft((current) => (current === rulesDraft ? result.worldRules : current));
          setRulesPhase("idle");
          setRulesNotice("");
        } catch {
          if (cancelled) return;
          setRulesPhase("idle");
          setRulesNotice("Check the text and try again.");
        }
      });
    }, rawAutosaveDelayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [episodeId, rulesDraft, rulesSaved, startTransition]);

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
      <label htmlFor={rulesId} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Story rules
        <textarea
          id={rulesId}
          value={rulesDraft}
          rows={3}
          onChange={(event) => {
            const next = event.target.value;
            setRulesDraft(next);
            if (next === rulesSaved) {
              setRulesPhase("idle");
              return;
            }
            setRulesPhase("saving");
            setRulesNotice("");
          }}
          className="min-h-24 w-full resize-y rounded-control border border-border bg-raised px-3 py-2 font-normal text-text outline-none placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-accent"
        />
      </label>
      <p className="text-sm text-text">What this story never does.</p>
      <p role="status" className="text-sm text-text">
        {rulesStatus}
      </p>
    </div>
  );
}
