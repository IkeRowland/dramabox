import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";
import {
  decryptSecret,
  encryptSecret,
  loadCredentialKey,
  secretSuffix,
} from "../providers/credentials";

export const XAI_MODELS_URL = "https://api.x.ai/v1/models";
export const XAI_API_KEY_URL = "https://api.x.ai/v1/api-key";
export const XAI_MANAGEMENT_VALIDATION_URL = "https://management-api.x.ai/auth/management-keys/validation";
export const rejectedGrokKeyMessage = "The key was rejected.";
export const uncheckedGrokKeyMessage = "The key could not be checked.";
export const grokBalanceUnavailable = "The Grok balance could not be loaded.";

const teamIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OrganizationGrokKeyStatus =
  | {
      ok: true;
      saved: boolean;
      suffix: string | null;
      updatedAt: string | null;
      managementSaved: boolean;
    }
  | { ok: false };

export type OpenedOrganizationGrokKey =
  | { ok: true; secret: string }
  | { ok: false; reason: "missing" | "unreadable" };

export type ResolvedJobCredential =
  | { ok: true; secret: string; vendor: "xai" }
  | { ok: false; reason: "missing" | "unreadable" };

type ReplaceGrokKey = (ciphertext: string, suffix: string) => Promise<void>;

export async function readOrganizationGrokKeyStatus(
  organizationId: string,
): Promise<OrganizationGrokKeyStatus> {
  const supabase = await createClient();
  const result = await supabase
    .from("organization_grok_keys")
    .select("secret_suffix, updated_at, management_suffix")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (result.error) return { ok: false };
  if (!result.data) return { ok: true, saved: false, suffix: null, updatedAt: null, managementSaved: false };

  const suffix = result.data.secret_suffix;
  const updatedAt = result.data.updated_at;
  const managementSuffix = result.data.management_suffix;
  if (typeof suffix !== "string" || typeof updatedAt !== "string") return { ok: false };
  return {
    ok: true,
    saved: true,
    suffix,
    updatedAt,
    managementSaved: typeof managementSuffix === "string" && managementSuffix.length === 4,
  };
}

export async function checkOrganizationGrokKey(
  secret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await fetchImpl(XAI_MODELS_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${secret}` },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 200) return { ok: true };
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: rejectedGrokKeyMessage };
    }
    return { ok: false, message: uncheckedGrokKeyMessage };
  } catch {
    return { ok: false, message: uncheckedGrokKeyMessage };
  }
}

export async function storeCheckedOrganizationGrokKey(input: {
  secret: string;
  replace: ReplaceGrokKey;
  fetchImpl?: typeof fetch;
  credentialKey?: Buffer | null;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const trimmed = input.secret.trim();
  if (trimmed.length < 8) return { ok: false, message: "Paste a key." };

  const key = input.credentialKey === undefined ? loadCredentialKey() : input.credentialKey;
  if (!key) return { ok: false, message: "The server encryption key is not set." };

  const checked = await checkOrganizationGrokKey(trimmed, input.fetchImpl);
  if (!checked.ok) return checked;

  const suffix = secretSuffix(trimmed);
  if (suffix.length !== 4) return { ok: false, message: "Paste a key." };

  await input.replace(encryptSecret(trimmed, key), suffix);
  return { ok: true };
}

export async function storeCheckedOrganizationGrokManagementKey(input: {
  secret: string;
  replace: ReplaceGrokKey;
  fetchImpl?: typeof fetch;
  credentialKey?: Buffer | null;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const trimmed = input.secret.trim();
  if (trimmed.length < 8) return { ok: false, message: "Paste a key." };

  const key = input.credentialKey === undefined ? loadCredentialKey() : input.credentialKey;
  if (!key) return { ok: false, message: "The server encryption key is not set." };

  const checked = await checkManagementKey(trimmed, input.fetchImpl);
  if (!checked.ok) return checked;

  const suffix = secretSuffix(trimmed);
  if (suffix.length !== 4) return { ok: false, message: "Paste a key." };

  await input.replace(encryptSecret(trimmed, key), suffix);
  return { ok: true };
}

export async function openOrganizationGrokKey(
  organizationId: string,
): Promise<OpenedOrganizationGrokKey> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  const result = await admin
    .from("organization_grok_keys")
    .select("secret_ciphertext")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (result.error) return { ok: false, reason: "unreadable" };
  const ciphertext = result.data?.secret_ciphertext;
  if (typeof ciphertext !== "string" || ciphertext === "") return { ok: false, reason: "missing" };

  const key = loadCredentialKey();
  if (!key) return { ok: false, reason: "unreadable" };
  try {
    return { ok: true, secret: decryptSecret(ciphertext, key) };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

export async function resolveJobCredential(organizationId: string): Promise<ResolvedJobCredential> {
  const opened = await openOrganizationGrokKey(organizationId);
  if (!opened.ok) return opened;
  return { ok: true, secret: opened.secret, vendor: "xai" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteUsd(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function integerCents(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

export function formatGrokUsd(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}$${Math.abs(amount).toFixed(2)}`;
}

export function grokApiBalanceLabel(amount: number): string {
  return `Grok API Balance: ${formatGrokUsd(amount)}`;
}

export function studioGrokBalanceLabel(amount: number): string {
  return `Grok Bal: ${formatGrokUsd(amount)}`;
}

export const grokBalancePollMs = 15_000;

export function readRemainingUsd(payload: unknown): number | null {
  if (!isRecord(payload) || !Object.hasOwn(payload, "remaining_balance")) return null;
  return finiteUsd(payload.remaining_balance);
}

export function readPrepaidUsd(payload: unknown): number | null {
  if (!isRecord(payload) || !isRecord(payload.total)) return null;
  const cents = integerCents(payload.total.val);
  if (cents === null) return null;
  if (cents === 0) return 0;
  return -cents / 100;
}

function readTeamId(payload: unknown): string | null {
  if (!isRecord(payload) || typeof payload.team_id !== "string") return null;
  return teamIdPattern.test(payload.team_id) ? payload.team_id : null;
}

async function readJson(
  secret: string,
  url: string,
  fetchImpl: typeof fetch,
): Promise<unknown | null> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${secret}` },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function prepaidBalanceUrl(teamId: string): string {
  return `https://management-api.x.ai/v1/billing/teams/${teamId}/prepaid/balance`;
}

export async function checkManagementKey(
  secret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await fetchImpl(XAI_MANAGEMENT_VALIDATION_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${secret}` },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 200) return { ok: true };
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: rejectedGrokKeyMessage };
    }
    return { ok: false, message: uncheckedGrokKeyMessage };
  } catch {
    return { ok: false, message: uncheckedGrokKeyMessage };
  }
}

export async function readGrokAccountBalance(
  inferenceSecret: string,
  managementSecret: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; usd: number } | { ok: false }> {
  const keyInfo = await readJson(inferenceSecret, XAI_API_KEY_URL, fetchImpl);
  if (keyInfo === null) return { ok: false };
  if (managementSecret) {
    const teamId = readTeamId(keyInfo);
    if (teamId) {
      const prepaid = await readJson(managementSecret, prepaidBalanceUrl(teamId), fetchImpl);
      const usd = prepaid === null ? null : readPrepaidUsd(prepaid);
      if (usd !== null) return { ok: true, usd };
    }
  }
  const direct = readRemainingUsd(keyInfo);
  if (direct !== null) return { ok: true, usd: direct };
  return { ok: false };
}

export async function openOrganizationGrokManagementKey(
  organizationId: string,
): Promise<OpenedOrganizationGrokKey> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  const result = await admin
    .from("organization_grok_keys")
    .select("management_ciphertext")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (result.error) return { ok: false, reason: "unreadable" };
  const ciphertext = result.data?.management_ciphertext;
  if (typeof ciphertext !== "string" || ciphertext === "") return { ok: false, reason: "missing" };

  const key = loadCredentialKey();
  if (!key) return { ok: false, reason: "unreadable" };
  try {
    return { ok: true, secret: decryptSecret(ciphertext, key) };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

export async function readOrganizationGrokBalance(
  organizationId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; usd: number } | { ok: false }> {
  const opened = await openOrganizationGrokKey(organizationId);
  if (!opened.ok) return { ok: false };
  const management = await openOrganizationGrokManagementKey(organizationId);
  return readGrokAccountBalance(opened.secret, management.ok ? management.secret : null, fetchImpl);
}
