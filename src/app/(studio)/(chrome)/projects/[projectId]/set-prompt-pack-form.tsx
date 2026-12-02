"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { setProjectPromptPack, type SetProjectPromptPackResult } from "./set-prompt-pack";

export function PromptPackChoice({
  projectId,
  promptPackId,
  packs,
}: {
  projectId: string;
  promptPackId: string | null;
  packs: { id: string; name: string }[];
}) {
  const router = useRouter();
  const selected =
    promptPackId && packs.some((pack) => pack.id === promptPackId) ? promptPackId : "";
  const [state, action, pending] = useActionState(
    async (_previous: SetProjectPromptPackResult | null, formData: FormData) => {
      const result = await setProjectPromptPack(_previous, formData);
      if (!("error" in result)) {
        router.refresh();
      }
      return result;
    },
    null,
  );
  const message = state && "error" in state ? state.error.message : null;

  return (
    <form action={action} className="flex min-w-0 flex-col gap-1">
      <input type="hidden" name="projectId" value={projectId} />
      <label
        htmlFor={`prompt-pack-${projectId}`}
        className="flex items-center gap-2 text-sm text-text"
      >
        Prompt pack
        <select
          id={`prompt-pack-${projectId}`}
          name="promptPackId"
          key={`${selected}:${message ?? ""}`}
          defaultValue={selected}
          disabled={pending}
          onChange={(event) => {
            event.currentTarget.form?.requestSubmit();
          }}
          className="h-[30px] max-w-48 cursor-pointer rounded-control border border-border bg-raised-3 px-2 text-xs font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60"
        >
          <option value="">None</option>
          {packs.map((pack) => (
            <option key={pack.id} value={pack.id}>
              {pack.name}
            </option>
          ))}
        </select>
      </label>
      {message ? (
        <p role="alert" className="text-xs text-danger">
          {message}
        </p>
      ) : null}
    </form>
  );
}
