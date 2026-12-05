"use client";

import { useActionState } from "react";
import { FavoriteToggle } from "../../../../components/assets/FavoriteToggle";
import { updatePromptPack, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const fieldClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700";

export function EditPromptPackForm({
  packId,
  name,
  body,
  favorite = false,
  canEdit = true,
}: {
  packId: string;
  name: string;
  body: string;
  favorite?: boolean;
  canEdit?: boolean;
}) {
  const [state, action, pending] = useActionState(updatePromptPack, initialState);

  return (
    <div className="flex max-w-md flex-col gap-3">
      <FavoriteToggle promptPackId={packId} favorite={favorite} />
      {canEdit ? (
        <form
          key={`${packId}:${name}:${body}`}
          action={action}
          className="flex max-w-md flex-col gap-3"
        >
          <input type="hidden" name="packId" value={packId} />
          <label
            htmlFor={`prompt-pack-name-${packId}`}
            className="flex flex-col gap-1 text-sm font-medium"
          >
            Name
            <input
              id={`prompt-pack-name-${packId}`}
              name="name"
              type="text"
              defaultValue={name}
              className={fieldClass}
            />
          </label>
          <label
            htmlFor={`prompt-pack-body-${packId}`}
            className="flex flex-col gap-1 text-sm font-medium"
          >
            Pack text
            <textarea
              id={`prompt-pack-body-${packId}`}
              name="body"
              rows={4}
              defaultValue={body}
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
            {pending ? "Saving pack…" : "Save pack"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
