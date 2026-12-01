"use client";

import { useActionState } from "react";
import { addVisualStyle, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function AddVisualStyleForm() {
  const [state, action, pending] = useActionState(addVisualStyle, initialState);

  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      <label htmlFor="visual-style-name" className="flex flex-col gap-1 text-sm font-medium">
        Visual style name
        <input id="visual-style-name" name="name" type="text" className={fieldClass} />
      </label>
      <label
        htmlFor="visual-style-fragment"
        className="flex flex-col gap-1 text-sm font-medium"
      >
        Prompt fragment
        <input
          id="visual-style-fragment"
          name="promptFragment"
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
        {pending ? "Adding visual style…" : "Add visual style"}
      </button>
    </form>
  );
}
