"use client";

import { useActionState } from "react";
import { updateVisualStyle, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function EditVisualStyleForm({
  styleId,
  name,
  lookLine,
  description,
  promptFragment,
}: {
  styleId: string;
  name: string;
  lookLine: string;
  description: string;
  promptFragment: string;
}) {
  const [state, action, pending] = useActionState(updateVisualStyle, initialState);

  return (
    <form
      key={`${styleId}:${name}:${lookLine}:${description}:${promptFragment}`}
      action={action}
      className="flex max-w-md flex-col gap-3"
    >
      <input type="hidden" name="styleId" value={styleId} />
      <label htmlFor={`style-name-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Visual style name
        <input
          id={`style-name-${styleId}`}
          name="name"
          type="text"
          defaultValue={name}
          className={fieldClass}
        />
      </label>
      <label htmlFor={`style-look-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Look
        <span className="font-normal text-text-muted">One sentence people see when they choose this look.</span>
        <input
          id={`style-look-${styleId}`}
          name="lookLine"
          type="text"
          defaultValue={lookLine}
          className={fieldClass}
        />
      </label>
      <label htmlFor={`style-description-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Description
        <span className="font-normal text-text-muted">A few sentences that explain the look.</span>
        <textarea
          id={`style-description-${styleId}`}
          name="description"
          rows={4}
          defaultValue={description}
          className={fieldClass}
        />
      </label>
      <label htmlFor={`style-fragment-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Prompt
        <span className="font-normal text-text-muted">The words later images start with.</span>
        <textarea
          id={`style-fragment-${styleId}`}
          name="promptFragment"
          rows={3}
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
