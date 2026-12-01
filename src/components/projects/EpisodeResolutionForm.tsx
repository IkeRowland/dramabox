"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import {
  episodeResolutions,
  isEpisodeResolution,
  resolutionLabel,
} from "../../lib/projects/episode-card";
import {
  setEpisodeResolution,
  type SetEpisodeResolutionResult,
} from "../../app/(studio)/(chrome)/projects/[projectId]/set-episode-resolution";

function fieldsFrom(formData: FormData): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    input[key] = typeof value === "string" ? value : "";
  }
  return input;
}

export function EpisodeResolutionForm({
  projectId,
  episodeId,
  resolution,
}: {
  projectId: string;
  episodeId: string;
  resolution: string;
}) {
  const router = useRouter();
  const shown = resolutionLabel(resolution);
  const [value, setValue] = useState(shown);
  const [state, action, pending] = useActionState(
    async (_previous: SetEpisodeResolutionResult | null, formData: FormData) => {
      const result = await setEpisodeResolution(projectId, fieldsFrom(formData));
      if (!("error" in result)) {
        router.refresh();
      }
      return result;
    },
    null,
  );
  const message = state && "error" in state ? state.error.message : null;
  const [seenState, setSeenState] = useState<SetEpisodeResolutionResult | null>(null);
  const [trackedShown, setTrackedShown] = useState(shown);
  if (state !== seenState) {
    setSeenState(state);
    if (message) setValue(shown);
  }
  if (shown !== trackedShown && !pending) {
    setTrackedShown(shown);
    if (!message) setValue(shown);
  }

  const options = isEpisodeResolution(shown)
    ? episodeResolutions
    : [shown, ...episodeResolutions];

  return (
    <form action={action} className="flex min-w-0 flex-col gap-1">
      <input type="hidden" name="episodeId" value={episodeId} />
      <label htmlFor={`resolution-${episodeId}`} className="sr-only">
        Resolution
      </label>
      <select
        id={`resolution-${episodeId}`}
        name="resolution"
        value={value}
        disabled={pending}
        onChange={(event) => {
          setValue(event.target.value);
          event.currentTarget.form?.requestSubmit();
        }}
        className="h-[30px] cursor-pointer appearance-none rounded-pill border border-border bg-raised-3 px-3 text-xs font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {message ? (
        <p role="alert" className="text-xs text-danger">
          {message}
        </p>
      ) : null}
    </form>
  );
}
