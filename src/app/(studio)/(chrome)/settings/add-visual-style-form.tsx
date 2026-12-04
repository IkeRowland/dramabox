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
      <label htmlFor="visual-style-brief" className="flex flex-col gap-1 text-sm font-medium">
        Brief
        <textarea id="visual-style-brief" name="brief" rows={3} className={fieldClass} />
      </label>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">Reference</legend>
        <label htmlFor="visual-style-reference-kind" className="flex flex-col gap-1 text-sm font-medium">
          Kind
          <select id="visual-style-reference-kind" name="referenceKind" className={fieldClass} defaultValue="">
            <option value="">None</option>
            <option value="image">Image</option>
            <option value="clip">Clip</option>
            <option value="url">URL</option>
          </select>
        </label>
        <label htmlFor="visual-style-reference-role" className="flex flex-col gap-1 text-sm font-medium">
          Role
          <select id="visual-style-reference-role" name="referenceRole" className={fieldClass} defaultValue="style">
            <option value="style">Style</option>
            <option value="light">Light</option>
            <option value="camera">Camera</option>
          </select>
        </label>
        <label htmlFor="visual-style-take" className="flex flex-col gap-1 text-sm font-medium">
          Take
          <input id="visual-style-take" name="takeNote" type="text" className={fieldClass} />
        </label>
        <label htmlFor="visual-style-leave" className="flex flex-col gap-1 text-sm font-medium">
          Leave
          <input id="visual-style-leave" name="leaveNote" type="text" className={fieldClass} />
        </label>
        <label htmlFor="visual-style-url" className="flex flex-col gap-1 text-sm font-medium">
          Link
          <input id="visual-style-url" name="sourceUrl" type="url" className={fieldClass} />
        </label>
        <label htmlFor="visual-style-file" className="flex flex-col gap-1 text-sm font-medium">
          Image or clip
          <input id="visual-style-file" name="referenceFile" type="file" className={fieldClass} />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input name="rightsConfirmed" type="checkbox" value="yes" />
          I may use this.
        </label>
      </fieldset>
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
