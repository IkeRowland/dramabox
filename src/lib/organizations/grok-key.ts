import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";
import {
  decryptSecret,
  encryptSecret,
  loadCredentialKey,
  secretSuffix,
} from "../providers/credentials";

export const XAI_MODELS_URL = "https://api.x.ai/v1/models";
export const rejectedGrokKeyMessage = "The key was rejected.";
export const uncheckedGrokKeyMessage = "The key could not be checked.";

export type OrganizationGrokKeyStatus =
  | { ok: true; saved: boolean; suffix: string | null; updatedAt: string | null }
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
    .select("secret_suffix, updated_at")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (result.error) return { ok: false };
  if (!result.data) return { ok: true, saved: false, suffix: null, updatedAt: null };

  const suffix = result.data.secret_suffix;
  const updatedAt = result.data.updated_at;
  if (typeof suffix !== "string" || typeof updatedAt !== "string") return { ok: false };
  return { ok: true, saved: true, suffix, updatedAt };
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
