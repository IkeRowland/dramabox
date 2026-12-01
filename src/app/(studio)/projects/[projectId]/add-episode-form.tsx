"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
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
}: {
  projectId: string;
  seasonId: string;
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

  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="seasonId" value={seasonId} />
      {message ? (
        <p role="alert" className="text-sm">
          {message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="w-fit rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-60"
      >
        {pending ? "Adding episode…" : "Add episode"}
      </button>
    </form>
  );
}
