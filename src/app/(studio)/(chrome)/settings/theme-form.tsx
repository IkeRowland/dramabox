"use client";

import { useActionState } from "react";
import type { ThemeChoice } from "../../../../lib/domain/organization";
import { setMemberTheme, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

const choices: Array<{ value: ThemeChoice; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function ThemeForm({ theme }: { theme: ThemeChoice }) {
  const [state, action, pending] = useActionState(setMemberTheme, initialState);

  return (
    <form key={theme} action={action} className="flex max-w-md flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Theme</legend>
        {choices.map((choice) => (
          <label
            key={choice.value}
            htmlFor={`theme-${choice.value}`}
            className="flex items-center gap-2 text-sm"
          >
            <input
              id={`theme-${choice.value}`}
              name="theme"
              type="radio"
              value={choice.value}
              defaultChecked={theme === choice.value}
            />
            {choice.label}
          </label>
        ))}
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
        {pending ? "Saving theme…" : "Save theme"}
      </button>
    </form>
  );
}
