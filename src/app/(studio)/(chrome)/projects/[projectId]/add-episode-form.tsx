"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { PrimaryButton } from "../../../../../components/ui/PrimaryButton";
import { PlusIcon } from "../../../../../components/projects/icons";
import { addEpisode, type AddEpisodeResult } from "./add-episode";

function fieldsFrom(formData: FormData): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    input[key] = typeof value === "string" ? value : "";
  }
  return input;
}

export function AddEpisodeForm({
  projectId,
  seasonId,
  variant,
  label = "Add episode",
}: {
  projectId: string;
  seasonId: string;
  variant: "button" | "card";
  label?: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    async (_previous: AddEpisodeResult | null, formData: FormData) => {
      const result = await addEpisode(projectId, fieldsFrom(formData));
      if (!("error" in result)) {
        router.refresh();
      }
      return result;
    },
    null,
  );

  const message = state && "error" in state ? state.error.message : null;
  const pendingLabel = "Adding episode…";

  if (variant === "card") {
    return (
      <form action={action} className="flex h-full flex-col gap-2">
        <input type="hidden" name="seasonId" value={seasonId} />
        <button
          type="submit"
          disabled={pending}
          className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border-strong bg-transparent px-4 text-sm text-text-muted transition-colors hover:border-accent hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60"
        >
          <span className="inline-flex size-9 items-center justify-center rounded-full border border-border-strong">
            <PlusIcon />
          </span>
          {pending ? pendingLabel : label}
        </button>
        {message ? (
          <p role="alert" className="text-center text-xs text-danger">
            {message}
          </p>
        ) : null}
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="seasonId" value={seasonId} />
      {message ? (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="shrink-0">
        <PlusIcon />
        {pending ? pendingLabel : "Add episode"}
      </PrimaryButton>
    </form>
  );
}
