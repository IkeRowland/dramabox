import { createCipheriv, createDecipheriv, randomBytes, type CipherKey } from "node:crypto";

export const CREDENTIAL_KEY_ENV = "PROVIDER_CREDENTIAL_KEY";
export const MUAPI_ENV = "MUAPI_API_KEY";

export const BUILT_IN_ORDER = ["muapi", "grok", "gemini", "openai", "fal"] as const;

export type AuthScheme = "bearer" | "x-api-key";
export type ProviderKind = "built_in" | "custom";
export type KeyMode = "sandbox" | "production";
export type SpendKind = "sandbox" | "live";

const SECRET_QUERY_NAMES = new Set(["key", "token", "secret", "api_key", "apikey"]);

export type CredentialChoice =
  | { use: "stored" }
  | { use: "env"; name: string }
  | { use: "blocked" }
  | { use: "missing" };

export function builtinEnvName(providerId: string): string | null {
  if (providerId === "muapi") return MUAPI_ENV;
  return null;
}

export function allowedAuthSchemes(providerId: string): readonly AuthScheme[] {
  if (providerId === "muapi") return ["x-api-key"];
  if (providerId === "grok" || providerId === "openai") return ["bearer"];
  return ["bearer", "x-api-key"];
}

export function normalizeBaseUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  if (url.hash !== "") return null;
  for (const name of url.searchParams.keys()) {
    if (SECRET_QUERY_NAMES.has(name.toLowerCase())) return null;
  }
  const serialized = url.toString().replace(/\/$/, "");
  if (serialized.length > 300 || serialized.includes("@")) return null;
  return serialized;
}

export function customProviderId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const tail = randomBytes(3).toString("hex");
  return `custom-${slug === "" ? "provider" : slug}-${tail}`;
}

export function secretSuffix(secret: string): string {
  return secret.trim().slice(-4);
}

export function maskedSuffix(suffix: string | null): string {
  if (!suffix) return "Not saved";
  return `••••${suffix}`;
}

export function keyModeLabel(mode: KeyMode | null): string {
  if (mode === "sandbox") return "Sandbox";
  if (mode === "production") return "Production";
  return "—";
}

export function formatSavedAt(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date)} UTC`;
}

/**
 * Spend is the ledger and job balance_kind. Quotes today always spend sandbox.
 * A stored production MuAPI key is not selected for that spend, and the env
 * fallback is not used in its place.
 */
export function selectCredential(input: {
  providerId: string;
  kind: ProviderKind;
  hasStoredSecret: boolean;
  keyMode: KeyMode | null;
  spend: SpendKind;
  envConfigured: boolean;
}): CredentialChoice {
  if (input.hasStoredSecret) {
    if (
      input.providerId === "muapi" &&
      input.spend === "sandbox" &&
      input.keyMode === "production"
    ) {
      return { use: "blocked" };
    }
    return { use: "stored" };
  }

  const envName = input.kind === "built_in" ? builtinEnvName(input.providerId) : null;
  if (envName && input.envConfigured) return { use: "env", name: envName };
  return { use: "missing" };
}

export function loadCredentialKey(raw = process.env[CREDENTIAL_KEY_ENV]): Buffer | null {
  const value = raw?.trim() ?? "";
  if (value === "") return null;
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
  const decoded = Buffer.from(value, "base64");
  if (decoded.length === 32) return decoded;
  return null;
}

export function encryptSecret(plain: string, key: CipherKey): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${Buffer.concat([iv, tag, ciphertext]).toString("base64url")}`;
}

export function decryptSecret(stored: string, key: CipherKey): string {
  if (!stored.startsWith("v1.")) throw new Error("unreadable");
  const raw = Buffer.from(stored.slice(3), "base64url");
  if (raw.length < 29) throw new Error("unreadable");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function probeUrl(providerId: string, baseUrl: string, kind: ProviderKind): string {
  const base = baseUrl.replace(/\/+$/, "");
  if (kind === "custom") return base;
  if (providerId === "muapi") {
    if (base.endsWith("/api/v1")) return `${base}/key/info`;
    return `${base}/api/v1/key/info`;
  }
  if (providerId === "gemini") {
    if (base.endsWith("/models")) return base;
    if (base.includes("/v1beta")) return `${base}/models`;
    return `${base}/v1beta/models`;
  }
  if (providerId === "openai" || providerId === "grok" || providerId === "fal") {
    if (base.endsWith("/models")) return base;
    return `${base}/models`;
  }
  return base;
}

export function authHeaders(
  providerId: string,
  scheme: AuthScheme,
  secret: string,
): Record<string, string> {
  if (scheme === "bearer") return { Authorization: `Bearer ${secret}` };
  if (providerId === "gemini") return { "x-goog-api-key": secret };
  if (providerId === "fal") return { Authorization: `Key ${secret}` };
  return { "x-api-key": secret };
}

export async function probeProvider(input: {
  providerId: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  authScheme: AuthScheme;
  secret: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; message: string }> {
  const url = probeUrl(input.providerId, input.baseUrl, input.kind);
  const headers = authHeaders(input.providerId, input.authScheme, input.secret);
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.ok) return { ok: true, message: `${input.name} accepted the key.` };
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: `${input.name} rejected the key.` };
    }
    return { ok: false, message: `${input.name} did not accept the key.` };
  } catch {
    return { ok: false, message: `${input.name} could not be reached.` };
  }
}

export function providerOrder(id: string, kind: ProviderKind): number {
  if (kind === "custom") return 100;
  const index = BUILT_IN_ORDER.indexOf(id as (typeof BUILT_IN_ORDER)[number]);
  return index === -1 ? 50 : index;
}
