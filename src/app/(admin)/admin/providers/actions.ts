"use server";

import { revalidatePath } from "next/cache";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import {
  allowedAuthSchemes,
  customProviderId,
  normalizeBaseUrl,
  type AuthScheme,
  type KeyMode,
} from "../../../../lib/providers/credentials";
import {
  addProvider,
  ProviderStoreError,
  removeProviderCredential,
  replaceProviderCredential,
  testStoredProvider,
} from "../../../../lib/providers/store";

export type ProviderActionState = {
  message: string;
} | null;

const initialFailure = "That action could not be completed.";

function failure(error: unknown): ProviderActionState {
  if (error instanceof ApiError && error.code === "unauthenticated") {
    return { message: "You need to sign in." };
  }
  if (error instanceof ApiError) return { message: "You are not a super admin." };
  if (error instanceof ProviderStoreError) return { message: storeMessage(error.code) };
  return { message: initialFailure };
}

function storeMessage(code: string): string {
  if (code === "unavailable") return "Stored credentials could not be loaded.";
  if (code === "encryption_key_missing") return "The server encryption key is not set.";
  if (code === "key_mode_required") return "Choose sandbox or production for MuAPI.";
  if (code === "invalid_base_url") return "Enter an https base URL.";
  if (code === "invalid_auth_scheme") return "Choose bearer or x-api-key.";
  if (code === "missing_secret") return "Enter a key.";
  if (code === "missing_credential") return "There is no stored key to remove.";
  if (code === "unknown_provider") return "That provider could not be found.";
  if (code === "duplicate_provider") return "That provider is already listed.";
  if (code === "invalid_provider") return "Enter a provider name.";
  return initialFailure;
}

async function actor(): Promise<{ userId: string } | ProviderActionState> {
  try {
    const admin = await requirePlatformAdmin();
    return { userId: admin.userId };
  } catch (error) {
    return failure(error);
  }
}

function readText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function readScheme(value: string, providerId: string): AuthScheme | null {
  const allowed = allowedAuthSchemes(providerId);
  if (value === "bearer" || value === "x-api-key") {
    return allowed.includes(value) ? value : null;
  }
  return allowed.length === 1 ? allowed[0] : null;
}

export async function updateProviderCredential(
  _previous: ProviderActionState,
  formData: FormData,
): Promise<ProviderActionState> {
  const signedIn = await actor();
  if (signedIn === null || !("userId" in signedIn)) return signedIn;

  const providerId = readText(formData, "providerId");
  const providerName = readText(formData, "providerName");
  const intent = readText(formData, "intent");
  const label = providerName === "" ? "Provider" : providerName;

  try {
    if (intent === "remove") {
      await removeProviderCredential({ actorUserId: signedIn.userId, providerId });
      revalidatePath("/admin/providers");
      return { message: `Removed the ${label} credential.` };
    }

    if (intent === "test") {
      return { message: await testStoredProvider(providerId) };
    }

    if (intent !== "save") return { message: initialFailure };

    const baseUrl = normalizeBaseUrl(readText(formData, "baseUrl"));
    if (!baseUrl) return { message: "Enter an https base URL." };
    const authScheme = readScheme(readText(formData, "authScheme"), providerId);
    if (!authScheme) return { message: "Choose bearer or x-api-key." };

    const secret = readText(formData, "secret");
    if (secret !== "" && secret.length < 8) return { message: "Enter a key." };

    let keyMode: KeyMode | null = null;
    if (providerId === "muapi") {
      const mode = readText(formData, "keyMode");
      if (mode !== "sandbox" && mode !== "production") {
        return { message: "Choose sandbox or production for MuAPI." };
      }
      keyMode = mode;
    }

    await replaceProviderCredential({
      actorUserId: signedIn.userId,
      providerId,
      baseUrl,
      authScheme,
      secret,
      keyMode,
    });
    revalidatePath("/admin/providers");
    return { message: `Saved the ${label} credential.` };
  } catch (error) {
    return failure(error);
  }
}

export async function createProvider(
  _previous: ProviderActionState,
  formData: FormData,
): Promise<ProviderActionState> {
  const signedIn = await actor();
  if (signedIn === null || !("userId" in signedIn)) return signedIn;

  const name = readText(formData, "name");
  if (name === "") return { message: "Enter a provider name." };
  const baseUrl = normalizeBaseUrl(readText(formData, "baseUrl"));
  if (!baseUrl) return { message: "Enter an https base URL." };
  const scheme = readText(formData, "authScheme");
  if (scheme !== "bearer" && scheme !== "x-api-key") {
    return { message: "Choose bearer or x-api-key." };
  }

  try {
    await addProvider({
      actorUserId: signedIn.userId,
      providerId: customProviderId(name),
      name,
      baseUrl,
      authScheme: scheme,
    });
    revalidatePath("/admin/providers");
    return { message: `Added ${name}.` };
  } catch (error) {
    return failure(error);
  }
}
