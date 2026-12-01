"use client";

import { useActionState } from "react";
import { moveVisualStyle, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

export function MoveVisualStyleForm({
  styleId,
  direction,
}: {
  styleId: string;
  direction: "up" | "down";
}) {
  const [state, action, pending] = useActionState(moveVisualStyle, initialState);
  const label = direction === "up" ? "Move up" : "Move down";

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="styleId" value={styleId} />
      <input type="hidden" name="direction" value={direction} />
      {state?.message ? (
        <p role="alert" className="text-sm">
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-foreground px-3 py-1.5 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Moving…" : label}
      </button>
    </form>
  );
}
