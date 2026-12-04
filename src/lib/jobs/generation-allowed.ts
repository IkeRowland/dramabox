import type { OwnSubscription } from "../billing/subscription";
import { readOwnSubscription } from "../billing/store";
import { readOrganizationGrokKeyStatus } from "../organizations/grok-key";
import { generationRefusal } from "./generation-gate";

export type GenerationReaders = {
  readSubscription: (organizationId: string) => Promise<OwnSubscription | null>;
  readKeySaved: (organizationId: string) => Promise<boolean>;
  now?: Date;
};

async function readSubscriptionSafe(organizationId: string): Promise<OwnSubscription | null> {
  try {
    return await readOwnSubscription(organizationId);
  } catch {
    return null;
  }
}

async function readStoredKey(organizationId: string): Promise<boolean> {
  const status = await readOrganizationGrokKeyStatus(organizationId);
  return status.ok && status.saved;
}

export async function assertGenerationAllowed(
  organizationId: string,
  readers?: GenerationReaders,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const readSubscription = readers?.readSubscription ?? readSubscriptionSafe;
  const readKeySaved = readers?.readKeySaved ?? readStoredKey;
  const now = readers?.now ?? new Date();
  const subscription = await readSubscription(organizationId);
  const keySaved = await readKeySaved(organizationId);
  const message = generationRefusal({
    status: subscription?.status ?? null,
    currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
    keySaved,
    now,
  });
  if (message) return { ok: false, message };
  return { ok: true };
}
