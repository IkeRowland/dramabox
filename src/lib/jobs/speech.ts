import { grokRequestFailedMessage, grokSpeech, grokSpeechModel } from "../grok/client";
import { openOrganizationGrokKey } from "../organizations/grok-key";
import type { SpeechRequest } from "../prompts/build";
import { grokBillConfirmCopy, grokKeyRequiredMessage } from "./generation-gate";
import { assertGenerationAllowed } from "./generation-allowed";
import { enqueue, type EnqueueInput } from "./enqueue";
import { createAdminClient } from "../supabase/admin";

export const speechConfirmCopy = grokBillConfirmCopy;

export type SpeechDependencies = {
  assertAllowed?: typeof assertGenerationAllowed;
  openKey?: (organizationId: string) => Promise<{ ok: true; secret: string } | { ok: false }>;
  fetchImpl?: typeof fetch;
  insert?: (row: EnqueueInput) => Promise<void>;
  saveLine?: (lineId: string, output: string) => Promise<void>;
};

async function openKey(organizationId: string): Promise<{ ok: true; secret: string } | { ok: false }> {
  const opened = await openOrganizationGrokKey(organizationId);
  if (!opened.ok) return { ok: false };
  return { ok: true, secret: opened.secret };
}

async function insertVoiceJob(row: EnqueueInput): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.from("jobs").insert({
      organization_id: row.organizationId,
      episode_id: null,
      shot_id: row.shotId ?? null,
      stage: "voice",
      status: "succeeded",
      balance_kind: "sandbox",
      credit_charge: 0,
      amount_usd: null,
      provider_billed: false,
      model_id: grokSpeechModel,
    });
  } catch {
    return;
  }
}

async function saveSpeechStem(organizationId: string, lineId: string, output: string): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin
      .from("spoken_lines")
      .update({ stem_path: output })
      .eq("id", lineId)
      .eq("organization_id", organizationId);
  } catch {
    return;
  }
}

export async function generateOffCameraSpeech(
  input: {
    organizationId: string;
    requests: readonly SpeechRequest[];
    confirmed: boolean;
  },
  deps: SpeechDependencies = {},
): Promise<{ ok: true; stored: string[] } | { ok: false; message: string }> {
  if (input.requests.length === 0) return { ok: true, stored: [] };
  if (!input.confirmed) return { ok: false, message: speechConfirmCopy };

  const allowed = await (deps.assertAllowed ?? assertGenerationAllowed)(input.organizationId);
  if (!allowed.ok) return allowed;

  const opened = await (deps.openKey ?? openKey)(input.organizationId);
  if (!opened.ok) return { ok: false, message: grokKeyRequiredMessage };

  const fetchImpl = deps.fetchImpl ?? fetch;
  const saveLine = deps.saveLine ?? ((lineId, output) => saveSpeechStem(input.organizationId, lineId, output));
  const insert = deps.insert ?? insertVoiceJob;
  const stored: string[] = [];
  for (const request of input.requests) {
    const spoken = await grokSpeech(opened.secret, request.body.text, fetchImpl);
    if (!spoken.ok || spoken.output === null || spoken.output.trim() === "") {
      return { ok: false, message: spoken.ok ? grokRequestFailedMessage : spoken.message };
    }
    await saveLine(request.lineId, spoken.output);
    const queued = await enqueue(
      {
        organizationId: input.organizationId,
        stage: "voice",
        lineId: request.lineId,
        creditCharge: 0,
      },
      { insert, assertAllowed: async () => ({ ok: true }) },
    );
    if (!queued.ok) return queued;
    stored.push(spoken.output);
  }
  return { ok: true, stored };
}
