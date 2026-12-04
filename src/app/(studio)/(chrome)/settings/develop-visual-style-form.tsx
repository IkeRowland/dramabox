"use client";

import { useActionState, useState } from "react";
import { developVisualStyle, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

function credits(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value);
}

export function DevelopVisualStyleForm({
  styleId,
  ready,
  busy,
  textPrice,
  picturePrice,
  total,
}: {
  styleId: string;
  ready: boolean;
  busy: boolean;
  textPrice: number;
  picturePrice: number;
  total: number;
}) {
  const [state, action, pending] = useActionState(developVisualStyle, initialState);
  const [open, setOpen] = useState(false);

  if (!ready) {
    return <p className="text-sm text-text">The develop price does not clear the provider cost.</p>;
  }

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
      <p className="text-sm text-text">
        1 text call and 3 pictures. Text {credits(textPrice)}. Each picture {credits(picturePrice)}. Total{" "}
        {credits(total)}.
      </p>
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
