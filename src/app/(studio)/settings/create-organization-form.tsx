"use client";

import { useActionState } from "react";
import {
  createOrganization,
  type SettingsActionState,
} from "./actions";

const initialState: SettingsActionState = null;

export function CreateOrganizationForm() {
  const [state, action, pending] = useActionState(
    createOrganization,
    initialState,
  );

  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      <label htmlFor="organization-name" className="flex flex-col gap-1 text-sm font-medium">
        Organization name
        <input
          id="organization-name"
          name="name"
          type="text"
          autoComplete="organization"
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700"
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
        {pending ? "Creating organization…" : "Create organization"}
      </button>
    </form>
  );
}
