import { readOpenPlanGrant, readOwnSubscription } from "../billing/store";
import type { OwnSubscription } from "../billing/subscription";
import { readOrganizationGrokKeyStatus } from "../organizations/grok-key";
import { generationRefusal } from "./generation-gate";

export type GenerationReaders = {
  readSubscription: (organizationId: string) => Promise<OwnSubscription | null>;
  readKeySaved: (organizationId: string) => Promise<boolean>;
  readGrantOpen?: (organizationId: string) => Promise<boolean>;
  now?: Date;
};

async function readSubscriptionSafe(organizationId: string): Promise<OwnSubscription | null> {
  try {
    return await readOwnSubscription(organizationId);
  } catch {
    return null;
  }
}

async function readGrantOpenSafe(organizationId: string): Promise<boolean> {
  try {
    const grant = await readOpenPlanGrant(organizationId);
    return grant != null;
  } catch {
    return false;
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
  const readGrantOpen = readers?.readGrantOpen ?? (readers ? async () => false : readGrantOpenSafe);
  const now = readers?.now ?? new Date();
  const subscription = await readSubscription(organizationId);
  const keySaved = await readKeySaved(organizationId);
  const grantOpen = await readGrantOpen(organizationId);
  const message = generationRefusal({
    status: subscription?.status ?? null,
    currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
    keySaved,
    now,
    grantOpen,
  });
  if (message) return { ok: false, message };
  return { ok: true };
}
