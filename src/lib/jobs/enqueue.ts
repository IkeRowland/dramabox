import { assertGenerationAllowed } from "./generation-allowed";

export const lipsyncRefusal = "Grok has no lip-sync model.";

export type EnqueueInput = {
  organizationId: string;
  stage: string;
  shotId?: string | null;
  lineId?: string | null;
  creditCharge?: number;
};

export type EnqueueDependencies = {
  insert?: (row: EnqueueInput) => Promise<void>;
  assertAllowed?: typeof assertGenerationAllowed;
};

export async function enqueue(
  input: EnqueueInput,
  deps: EnqueueDependencies = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (input.stage === "lipsync") return { ok: false, message: lipsyncRefusal };
  if (input.stage === "voice") {
    const allowed = await (deps.assertAllowed ?? assertGenerationAllowed)(input.organizationId);
    if (!allowed.ok) return allowed;
  }
  if (deps.insert) await deps.insert({ ...input, creditCharge: input.creditCharge ?? 0 });
  return { ok: true };
}
