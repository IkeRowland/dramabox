import { createAdminClient } from "../supabase/admin";
import {
  builtinEnvName,
  decryptSecret,
  encryptSecret,
  loadCredentialKey,
  probeProvider,
  providerOrder,
  secretSuffix,
  selectCredential,
  type AuthScheme,
  type KeyMode,
  type ProviderKind,
  type SpendKind,
} from "./credentials";

export class ProviderStoreError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "ProviderStoreError";
    this.code = code;
  }
}

export type ProviderDirectoryRow = {
  id: string;
  name: string;
  baseUrl: string;
  authScheme: AuthScheme;
  kind: ProviderKind;
  secretSuffix: string | null;
  keyMode: KeyMode | null;
  updatedAt: string | null;
};

type ProviderRecord = {
  id: string;
  name: string;
  baseUrl: string;
  authScheme: AuthScheme;
  kind: ProviderKind;
};

type StoredMaterial = ProviderRecord & {
  hasStoredSecret: boolean;
  keyMode: KeyMode | null;
  ciphertext: string | null;
};

const KNOWN_ERRORS = [
  "not_platform_admin",
  "unknown_provider",
  "invalid_base_url",
  "invalid_auth_scheme",
  "key_mode_required",
  "missing_secret",
  "invalid_suffix",
  "missing_credential",
  "reserved_provider",
  "invalid_provider",
  "duplicate_provider",
] as const;

function adminClient() {
  try {
    return createAdminClient();
  } catch {
    throw new ProviderStoreError("unavailable");
  }
}

function raiseRpc(error: { message: string } | null): void {
  if (!error) return;
  for (const code of KNOWN_ERRORS) {
    if (error.message.includes(code)) throw new ProviderStoreError(code);
  }
  throw new ProviderStoreError("failed");
}

function isScheme(value: string): value is AuthScheme {
  return value === "bearer" || value === "x-api-key";
}

function isKind(value: string): value is ProviderKind {
  return value === "built_in" || value === "custom";
}

function isKeyMode(value: string | null): value is KeyMode | null {
  return value === null || value === "sandbox" || value === "production";
}

function asProvider(row: {
  id: string;
  name: string;
  base_url: string;
  auth_scheme: string;
  kind: string;
}): ProviderRecord | null {
  if (!isScheme(row.auth_scheme) || !isKind(row.kind)) return null;
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.base_url,
    authScheme: row.auth_scheme,
    kind: row.kind,
  };
}

export async function listProviders(): Promise<ProviderDirectoryRow[]> {
  const admin = adminClient();
  const providers = await admin.from("providers").select("id, name, base_url, auth_scheme, kind");
  if (providers.error) throw new ProviderStoreError("failed");
  const credentials = await admin
    .from("provider_credentials")
    .select("provider_id, secret_suffix, key_mode, updated_at");
  if (credentials.error) throw new ProviderStoreError("failed");

  const saved = new Map<
    string,
    { secretSuffix: string; keyMode: string | null; updatedAt: string }
  >();
  for (const row of credentials.data ?? []) {
    saved.set(row.provider_id, {
      secretSuffix: row.secret_suffix,
      keyMode: row.key_mode,
      updatedAt: row.updated_at,
    });
  }

  const rows: ProviderDirectoryRow[] = [];
  for (const row of providers.data ?? []) {
    const provider = asProvider(row);
    if (!provider || provider.id === "fal") continue;
    const credential = saved.get(provider.id);
    const keyMode = credential ? credential.keyMode : null;
    if (!isKeyMode(keyMode)) continue;
    rows.push({
      ...provider,
      secretSuffix: credential?.secretSuffix ?? null,
      keyMode,
      updatedAt: credential?.updatedAt ?? null,
    });
  }

  rows.sort((left, right) => {
    const order = providerOrder(left.id, left.kind) - providerOrder(right.id, right.kind);
    if (order !== 0) return order;
    return left.name.localeCompare(right.name);
  });
  return rows;
}

async function loadMaterial(providerId: string): Promise<StoredMaterial | null> {
  const admin = adminClient();
  const providerResult = await admin
    .from("providers")
    .select("id, name, base_url, auth_scheme, kind")
    .eq("id", providerId)
    .maybeSingle();
  if (providerResult.error) throw new ProviderStoreError("failed");
  if (!providerResult.data) return null;
  const provider = asProvider(providerResult.data);
  if (!provider) throw new ProviderStoreError("failed");

  const credentialResult = await admin
    .from("provider_credentials")
    .select("secret_ciphertext, key_mode")
    .eq("provider_id", providerId)
    .maybeSingle();
  if (credentialResult.error) throw new ProviderStoreError("failed");
  const credential = credentialResult.data;
  const keyMode = credential?.key_mode ?? null;
  if (!isKeyMode(keyMode)) throw new ProviderStoreError("failed");

  return {
    ...provider,
    hasStoredSecret: credential !== null,
    keyMode,
    ciphertext: credential?.secret_ciphertext ?? null,
  };
}

export async function replaceProviderCredential(input: {
  actorUserId: string;
  providerId: string;
  baseUrl: string;
  authScheme: AuthScheme;
  secret: string;
  keyMode: KeyMode | null;
}): Promise<void> {
  let ciphertext = "";
  let suffix = "";
  if (input.secret !== "") {
    const key = loadCredentialKey();
    if (!key) throw new ProviderStoreError("encryption_key_missing");
    ciphertext = encryptSecret(input.secret, key);
    suffix = secretSuffix(input.secret);
  }

  const admin = adminClient();
  const { error } = await admin.rpc("replace_provider_credential", {
    actor_user_id: input.actorUserId,
    provider_id: input.providerId,
    base_url: input.baseUrl,
    auth_scheme: input.authScheme,
    secret_ciphertext: ciphertext,
    secret_suffix: suffix,
    key_mode: input.keyMode,
  });
  raiseRpc(error);
}

export async function removeProviderCredential(input: {
  actorUserId: string;
  providerId: string;
}): Promise<void> {
  const admin = adminClient();
  const { error } = await admin.rpc("remove_provider_credential", {
    actor_user_id: input.actorUserId,
    provider_id: input.providerId,
  });
  raiseRpc(error);
}

export async function addProvider(input: {
  actorUserId: string;
  providerId: string;
  name: string;
  baseUrl: string;
  authScheme: AuthScheme;
}): Promise<void> {
  const admin = adminClient();
  const { error } = await admin.rpc("add_provider", {
    actor_user_id: input.actorUserId,
    provider_id: input.providerId,
    provider_name: input.name,
    base_url: input.baseUrl,
    auth_scheme: input.authScheme,
  });
  raiseRpc(error);
}

export async function testStoredProvider(providerId: string): Promise<string> {
  const material = await loadMaterial(providerId);
  if (!material) return "That provider could not be found.";
  if (!material.hasStoredSecret || !material.ciphertext) return "There is no stored key to test.";
  const key = loadCredentialKey();
  if (!key) return "The server encryption key is not set.";
  let secret: string;
  try {
    secret = decryptSecret(material.ciphertext, key);
  } catch {
    return "The stored key could not be read.";
  }
  const result = await probeProvider({
    providerId: material.id,
    name: material.name,
    kind: material.kind,
    baseUrl: material.baseUrl,
    authScheme: material.authScheme,
    secret,
  });
  return result.message;
}

export type ResolvedCredential =
  | {
      ok: true;
      source: "stored" | "env";
      secret: string;
      providerId: string;
      baseUrl: string;
      authScheme: AuthScheme;
      keyMode: KeyMode | null;
    }
  | { ok: false; reason: "production_key_blocked" | "missing" | "unreadable" | "unknown_provider" };

export async function resolveProviderCredential(input: {
  providerId: string;
  spend: SpendKind;
}): Promise<ResolvedCredential> {
  const material = await loadMaterial(input.providerId);
  if (!material) return { ok: false, reason: "unknown_provider" };

  const envName = builtinEnvName(material.id);
  const envValue = envName ? (process.env[envName] ?? "").trim() : "";
  const choice = selectCredential({
    providerId: material.id,
    kind: material.kind,
    hasStoredSecret: material.hasStoredSecret,
    keyMode: material.keyMode,
    spend: input.spend,
    envConfigured: envValue !== "",
  });

  if (choice.use === "blocked") return { ok: false, reason: "production_key_blocked" };
  if (choice.use === "missing") return { ok: false, reason: "missing" };
  if (choice.use === "env") {
    return {
      ok: true,
      source: "env",
      secret: envValue,
      providerId: material.id,
      baseUrl: material.baseUrl,
      authScheme: material.authScheme,
      keyMode: null,
    };
  }

  if (!material.ciphertext) return { ok: false, reason: "missing" };
  const key = loadCredentialKey();
  if (!key) return { ok: false, reason: "unreadable" };
  try {
    return {
      ok: true,
      source: "stored",
      secret: decryptSecret(material.ciphertext, key),
      providerId: material.id,
      baseUrl: material.baseUrl,
      authScheme: material.authScheme,
      keyMode: material.keyMode,
    };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

export async function openStoredProviderKey(providerId: string): Promise<
  | {
      ok: true;
      secret: string;
      name: string;
      baseUrl: string;
      authScheme: AuthScheme;
      keyMode: KeyMode | null;
    }
  | { ok: false; reason: "unknown_provider" | "missing" | "unreadable" }
> {
  const material = await loadMaterial(providerId);
  if (!material || material.id === "fal") return { ok: false, reason: "unknown_provider" };
  if (!material.ciphertext) return { ok: false, reason: "missing" };
  const key = loadCredentialKey();
  if (!key) return { ok: false, reason: "unreadable" };
  try {
    return {
      ok: true,
      secret: decryptSecret(material.ciphertext, key),
      name: material.name,
      baseUrl: material.baseUrl,
      authScheme: material.authScheme,
      keyMode: material.keyMode,
    };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}
