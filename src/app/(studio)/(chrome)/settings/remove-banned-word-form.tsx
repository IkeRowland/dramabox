"use client";

import { useActionState } from "react";
import { removeBannedWord, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

export function RemoveBannedWordForm({ wordId }: { wordId: string }) {
  const [state, action, pending] = useActionState(removeBannedWord, initialState);

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="wordId" value={wordId} />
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
        {pending ? "Removing…" : "Remove"}
      </button>
    </form>
  );
}
