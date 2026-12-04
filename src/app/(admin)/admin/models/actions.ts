"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { connectProviderModel } from "../../../../lib/models/connect";
import {
  modelTasks,
  modalityForTask,
  type ModelModality,
  type ModelTaskStage,
  type ModelTier,
} from "../../../../lib/models/rules";
import { testingCreditPrice } from "../../../../lib/models/setup";
import {
  loadModelConsole,
  ModelStoreError,
  saveModelCatalog,
  saveTaskRoute,
  retireModelCatalog,
} from "../../../../lib/models/store";
import type { AuthScheme } from "../../../../lib/providers/credentials";
import { ProviderStoreError, listProviders, openStoredProviderKey, replaceProviderCredential } from "../../../../lib/providers/store";

export type ModelActionState = {
  message: string;
} | null;

const initialFailure = "That action could not be completed.";

const modalitySchema = z.enum(["chat", "image", "video", "voice", "lipsync"]);
const tierSchema = z.enum(["draft", "final"]);
const stageSchema = z.enum([
  "rewrite",
  "extract",
  "sheet",
  "still",
  "motion",
  "video",
  "voice",
  "lipsync",
]);

const saveSchema = z.strictObject({
  modelId: z.string().trim().max(80),
  providerId: z.string().trim().min(1).max(64),
  displayName: z.string().trim().min(1).max(80),
  modality: modalitySchema,
  tier: tierSchema,
});

function failure(error: unknown): ModelActionState {
  if (error instanceof ApiError && error.code === "unauthenticated") {
    return { message: "You need to sign in." };
  }
  if (error instanceof ApiError) return { message: "You are not a super admin." };
  if (error instanceof ModelStoreError) return { message: storeMessage(error.code) };
  if (error instanceof ProviderStoreError) return { message: storeMessage(error.code) };
  return { message: initialFailure };
}

function storeMessage(code: string): string {
  if (code === "not_authenticated") return "You need to sign in.";
  if (code === "not_platform_admin") return "You are not a super admin.";
  if (code === "unknown_provider") return "Choose a provider.";
  if (code === "invalid_display_name") return "Enter a display name.";
  if (code === "invalid_modality") return "Choose a modality.";
  if (code === "invalid_tier") return "Choose draft or final.";
  if (code === "invalid_endpoint") return "That model could not be saved.";
  if (code === "invalid_cost") return "That model could not be saved.";
  if (code === "invalid_price") return "That model could not be saved.";
  if (code === "price_not_above_cost") return "That model could not be saved.";
  if (code === "invalid_template") return "That model could not be saved.";
  if (code === "encryption_key_missing") return "The server encryption key is not set.";
  if (code === "model_not_found") return "That catalog row could not be found.";
  if (code === "model_retired") return "That catalog row is retired.";
  if (code === "modality_mismatch") return "That row does not match this task.";
  if (code === "model_not_live") return "Choose a live row.";
  if (code === "model_not_routable") return "That row needs a display name before it can be assigned.";
  if (code === "invalid_route") return "That task could not be routed.";
  return initialFailure;
}

function readText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

async function actor(): Promise<{ userId: string } | ModelActionState> {
  try {
    const admin = await requirePlatformAdmin();
    return { userId: admin.userId };
  } catch (error) {
    return failure(error);
  }
}

async function resolveConnection(input: {
  providerId: string;
  name: string;
  baseUrl: string;
  authScheme: AuthScheme;
  modality: ModelModality;
  secret: string;
}): Promise<{ endpoint: string; inputTemplate: Record<string, unknown>; keyMode: "sandbox" | "production" | null; message: string } | ModelActionState> {
  const connected = await connectProviderModel(input);
  if (!connected.ok) return { message: connected.message };
  return connected;
}

export async function saveCatalogRow(
  _previous: ModelActionState,
  formData: FormData,
): Promise<ModelActionState> {
  const signedIn = await actor();
  if (signedIn === null || !("userId" in signedIn)) return signedIn;

  const intent = readText(formData, "intent");
  if (intent === "retire") {
    const modelId = readText(formData, "modelId");
    if (modelId === "") return { message: "That model could not be found." };
    try {
      await retireModelCatalog(modelId);
      revalidatePath("/admin/models");
      return { message: "Retired the model." };
    } catch (error) {
      return failure(error);
    }
  }

  if (intent !== "save") return { message: initialFailure };

  const parsed = saveSchema.safeParse({
    modelId: readText(formData, "modelId"),
    providerId: readText(formData, "providerId"),
    displayName: readText(formData, "displayName"),
    modality: readText(formData, "modality"),
    tier: readText(formData, "tier"),
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path[0]);
    if (fields.includes("providerId")) return { message: "Choose a provider." };
    if (fields.includes("displayName")) return { message: "Enter a display name." };
    if (fields.includes("modality")) return { message: "Choose a modality." };
    if (fields.includes("tier")) return { message: "Choose draft or final." };
    return { message: initialFailure };
  }

  let providers: Awaited<ReturnType<typeof listProviders>>;
  let current: Awaited<ReturnType<typeof loadModelConsole>>;
  try {
    [providers, current] = await Promise.all([listProviders(), loadModelConsole()]);
  } catch (error) {
    return failure(error);
  }

  const provider = providers.find((item) => item.id === parsed.data.providerId);
  if (!provider) return { message: "Choose a provider." };

  const secret = readText(formData, "secret");
  if (secret !== "" && secret.length < 8) return { message: "Paste a key." };

  let key = secret;
  if (key === "") {
    try {
      const opened = await openStoredProviderKey(provider.id);
      if (!opened.ok) return { message: "Paste a key." };
      key = opened.secret;
    } catch (error) {
      return failure(error);
    }
  }
  const connected = await resolveConnection({
    providerId: provider.id,
    name: provider.name,
    baseUrl: provider.baseUrl,
    authScheme: provider.authScheme,
    modality: parsed.data.modality,
    secret: key,
  });
  if (connected === null || !("endpoint" in connected)) return connected;

  if (secret !== "") {
    try {
      await replaceProviderCredential({
        actorUserId: signedIn.userId,
        providerId: provider.id,
        baseUrl: provider.baseUrl,
        authScheme: provider.authScheme,
        secret,
        keyMode: provider.id === "muapi" ? connected.keyMode : null,
      });
    } catch (error) {
      return failure(error);
    }
  }

  try {
    const modelId = await saveModelCatalog({
      modelId: parsed.data.modelId,
      providerId: provider.id,
      displayName: parsed.data.displayName,
      modality: parsed.data.modality,
      tier: parsed.data.tier,
      endpoint: connected.endpoint,
      latestAmountUsd: null,
      creditPrice: testingCreditPrice,
      live: true,
      inputTemplate: connected.inputTemplate,
    });
    await fillEmptyRoutes(current, modelId, parsed.data.modality, parsed.data.tier);
    revalidatePath("/admin/models");
    revalidatePath("/admin/providers");
    return { message: `${connected.message} Saved ${parsed.data.displayName}.` };
  } catch (error) {
    return failure(error);
  }
}

async function fillEmptyRoutes(
  current: { routes: Array<{ stage: ModelTaskStage; tier: ModelTier; modelId: string }> },
  modelId: string,
  modality: ModelModality,
  tier: ModelTier,
): Promise<void> {
  for (const task of modelTasks) {
    if (task.modality !== modality) continue;
    const existing = current.routes.find((route) => route.stage === task.stage && route.tier === tier);
    if (existing) continue;
    await saveTaskRoute({ stage: task.stage, tier, modelId });
  }
}

export async function saveRoutes(
  _previous: ModelActionState,
  formData: FormData,
): Promise<ModelActionState> {
  const signedIn = await actor();
  if (signedIn === null || !("userId" in signedIn)) return signedIn;

  let current: Awaited<ReturnType<typeof loadModelConsole>>;
  try {
    current = await loadModelConsole();
  } catch (error) {
    return failure(error);
  }

  const changes: Array<{ stage: ModelTaskStage; tier: ModelTier; modelId: string }> = [];
  for (const task of modelTasks) {
    for (const tier of ["draft", "final"] as const) {
      const next = readText(formData, `route.${task.stage}.${tier}`);
      const previous = current.routes.find((route) => route.stage === task.stage && route.tier === tier);
      const previousId = previous?.modelId ?? "";
      if (next === previousId) continue;
      if (next !== "") {
        const modality = modalityForTask(task.stage);
        const row = current.rows.find((item) => item.id === next);
        if (!row || row.modality !== modality || !row.liveEnabled || row.retiredAt !== null) {
          return { message: "Choose a live row for that task." };
        }
      }
      const stage = stageSchema.safeParse(task.stage);
      const parsedTier = tierSchema.safeParse(tier);
      if (!stage.success || !parsedTier.success) return { message: "That task could not be routed." };
      changes.push({ stage: stage.data, tier: parsedTier.data, modelId: next });
    }
  }

  if (changes.length === 0) return { message: "No routes changed." };

  try {
    for (const change of changes) {
      await saveTaskRoute(change);
    }
    revalidatePath("/admin/models");
    return { message: "Saved the routes." };
  } catch (error) {
    revalidatePath("/admin/models");
    return failure(error);
  }
}
