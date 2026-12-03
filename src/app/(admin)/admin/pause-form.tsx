"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../components/ui/PrimaryButton";
import { setLiveGeneration, type LiveGenerationState } from "./actions";

const initialState: LiveGenerationState = null;

export function PauseLiveGenerationForm({ paused }: { paused: boolean }) {
  const [state, action, pending] = useActionState(setLiveGeneration, initialState);

  return (
    <form action={action} className="flex flex-col gap-3">
      <p className="text-sm text-text">
        {paused ? "Live generation is paused." : "Live generation is running."}
      </p>
      <p className="text-sm text-text-muted">
        Pausing blocks new live jobs. Sandbox jobs keep running. Jobs already queued or running
        stay as they are.
      </p>
      <input type="hidden" name="paused" value={paused ? "false" : "true"} />
      <PrimaryButton type="submit" disabled={pending}>
        {paused ? "Resume live generation" : "Pause live generation"}
      </PrimaryButton>
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
