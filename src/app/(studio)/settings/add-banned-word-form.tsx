"use client";

import { useActionState } from "react";
import { addBannedWord, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function AddBannedWordForm() {
  const [state, action, pending] = useActionState(addBannedWord, initialState);

  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      <label htmlFor="banned-word" className="flex flex-col gap-1 text-sm font-medium">
        Banned word
        <input id="banned-word" name="word" type="text" className={fieldClass} />
      </label>
      <label
        htmlFor="banned-word-replacement"
        className="flex flex-col gap-1 text-sm font-medium"
      >
        Replacement
        <input
          id="banned-word-replacement"
          name="replacement"
          type="text"
          className={fieldClass}
        />
      </label>
      {state?.message ? (
        <p role="alert" className="text-sm">
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-60"
      >
        {pending ? "Adding banned word…" : "Add banned word"}
      </button>
    </form>
  );
}
