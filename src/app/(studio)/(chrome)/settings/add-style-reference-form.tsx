"use client";

import { useActionState } from "react";
import { addStyleReference, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function AddStyleReferenceForm({ styleId }: { styleId: string }) {
  const [state, action, pending] = useActionState(addStyleReference, initialState);

  return (
    <form action={action} className="flex max-w-md flex-col gap-3">
      <input type="hidden" name="styleId" value={styleId} />
      <p className="text-sm font-normal text-text-muted">
        One picture, clip, or link. Develop uses it only after you confirm you may use it.
      </p>
      <label htmlFor={`reference-kind-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Kind
        <select id={`reference-kind-${styleId}`} name="referenceKind" className={fieldClass} defaultValue="image">
          <option value="image">Image</option>
          <option value="clip">Clip</option>
          <option value="url">URL</option>
        </select>
      </label>
      <label htmlFor={`reference-role-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Use it for
        <select id={`reference-role-${styleId}`} name="referenceRole" className={fieldClass} defaultValue="style">
          <option value="style">Style</option>
          <option value="light">Light</option>
          <option value="camera">Camera</option>
        </select>
      </label>
      <label htmlFor={`reference-take-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Take
        <input id={`reference-take-${styleId}`} name="takeNote" type="text" className={fieldClass} />
      </label>
      <label htmlFor={`reference-leave-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Leave
        <input id={`reference-leave-${styleId}`} name="leaveNote" type="text" className={fieldClass} />
      </label>
      <label htmlFor={`reference-url-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Link
        <input id={`reference-url-${styleId}`} name="sourceUrl" type="url" className={fieldClass} />
      </label>
      <label htmlFor={`reference-file-${styleId}`} className="flex flex-col gap-1 text-sm font-medium">
        Image or clip
        <input id={`reference-file-${styleId}`} name="referenceFile" type="file" className={fieldClass} />
      </label>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input name="rightsConfirmed" type="checkbox" value="yes" />
        I may use this.
      </label>
      {state?.message ? (
        <p role="alert" className="text-sm">
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Adding reference…" : "Add reference"}
      </button>
    </form>
  );
}
