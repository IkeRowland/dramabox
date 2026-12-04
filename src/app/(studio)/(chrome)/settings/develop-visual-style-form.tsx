"use client";

import { useActionState, useState } from "react";
import { developConfirmCopy } from "../../../../lib/jobs/generation-gate";
import { developVisualStyle, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

export function DevelopVisualStyleForm({
  styleId,
  busy,
}: {
  styleId: string;
  busy: boolean;
}) {
  const [state, action, pending] = useActionState(developVisualStyle, initialState);
  const [open, setOpen] = useState(false);

  if (busy) {
    return <p className="text-sm text-text">That visual style is already developing.</p>;
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
      >
        Develop
      </button>
    );
  }

  return (
    <form action={action} className="flex max-w-md flex-col gap-3">
      <input type="hidden" name="styleId" value={styleId} />
      <p className="text-sm text-text">{developConfirmCopy}</p>
      {state?.message ? (
        <p role="alert" className="text-sm">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-60"
        >
          {pending ? "Developing…" : "Confirm"}
        </button>
      </div>
    </form>
  );
}
