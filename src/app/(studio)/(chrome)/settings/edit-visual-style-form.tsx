"use client";

import { useActionState } from "react";
import { updateVisualStyle, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function EditVisualStyleForm({
  styleId,
  name,
  promptFragment,
}: {
  styleId: string;
  name: string;
  promptFragment: string;
}) {
  const [state, action, pending] = useActionState(updateVisualStyle, initialState);

  return (
    <form
      key={`${styleId}:${name}:${promptFragment}`}
      action={action}
      className="flex max-w-md flex-col gap-3"
    >
      <input type="hidden" name="styleId" value={styleId} />
      <label
        htmlFor={`style-name-${styleId}`}
        className="flex flex-col gap-1 text-sm font-medium"
      >
        Visual style name
        <input
          id={`style-name-${styleId}`}
          name="name"
          type="text"
          defaultValue={name}
          className={fieldClass}
        />
      </label>
      <label
        htmlFor={`style-fragment-${styleId}`}
        className="flex flex-col gap-1 text-sm font-medium"
      >
        Prompt fragment
        <input
          id={`style-fragment-${styleId}`}
          name="promptFragment"
          type="text"
          defaultValue={promptFragment}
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
        {pending ? "Saving visual style…" : "Save visual style"}
      </button>
    </form>
  );
}
