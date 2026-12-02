"use client";

import { useActionState } from "react";
import { addPromptPack, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function AddPromptPackForm({ submitLabel = "Add pack" }: { submitLabel?: string }) {
  const [state, action, pending] = useActionState(addPromptPack, initialState);

  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      <label htmlFor="prompt-pack-name" className="flex flex-col gap-1 text-sm font-medium">
        Name
        <input id="prompt-pack-name" name="name" type="text" className={fieldClass} />
      </label>
      <label htmlFor="prompt-pack-body" className="flex flex-col gap-1 text-sm font-medium">
        Pack text
        <textarea id="prompt-pack-body" name="body" rows={4} className={fieldClass} />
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
        {pending ? "Adding pack…" : submitLabel}
      </button>
    </form>
  );
}
