export const liveGenerationPausedMessage = "Live generation is paused.";

export type EnqueueBalanceKind = "sandbox" | "live";

export function liveEnqueueDecision(input: {
  balanceKind: EnqueueBalanceKind;
  paused: boolean;
}): { ok: true } | { ok: false; message: typeof liveGenerationPausedMessage } {
  if (input.balanceKind === "live" && input.paused) {
    return { ok: false, message: liveGenerationPausedMessage };
  }
  return { ok: true };
}
