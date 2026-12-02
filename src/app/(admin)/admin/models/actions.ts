"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import {
  acceptsLiveCreditPrice,
  modelTasks,
  modalityForTask,
  roundMoney,
  type ModelTaskStage,
  type ModelTier,
} from "../../../../lib/models/rules";
import {
  loadModelConsole,
  ModelStoreError,
  saveModelCatalog,
  saveTaskRoute,
  retireModelCatalog,
} from "../../../../lib/models/store";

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
  endpoint: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((value) => !/\s/.test(value)),
  latestAmountUsd: z.number().finite().nonnegative().max(999999).nullable(),
  creditPrice: z.number().finite().nonnegative().max(99999999).nullable(),
  live: z.boolean(),
});

function failure(error: unknown): ModelActionState {
  if (error instanceof ApiError && error.code === "unauthenticated") {
    return { message: "You need to sign in." };
  }
  if (error instanceof ApiError) return { message: "You are not a super admin." };
  if (error instanceof ModelStoreError) return { message: storeMessage(error.code) };
  return { message: initialFailure };
}

function storeMessage(code: string): string {
  if (code === "not_authenticated") return "You need to sign in.";
  if (code === "not_platform_admin") return "You are not a super admin.";
  if (code === "unknown_provider") return "Choose a provider.";
  if (code === "invalid_display_name") return "Enter a display name.";
  if (code === "invalid_modality") return "Choose a modality.";
  if (code === "invalid_tier") return "Choose draft or final.";
  if (code === "invalid_endpoint") return "Enter an endpoint without spaces.";
  if (code === "invalid_cost") return "Enter a provider cost that is zero or more.";
  if (code === "invalid_price") return "Enter a credit price that is zero or more.";
  if (code === "price_not_above_cost") return "A live credit price has to be above the stored cost.";
  if (code === "invalid_template") return "Paste the request body as a JSON object.";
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

function readOptionalNumber(formData: FormData, name: string): number | null | undefined {
  const raw = readText(formData, name);
  if (raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  return value;
}

function parseTemplate(raw: string): Record<string, unknown> | null {
  if (raw === "") return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function actor(): Promise<ModelActionState | null> {
  try {
    await requirePlatformAdmin();
    return null;
  } catch (error) {
    return failure(error);
  }
}

export async function saveCatalogRow(
  _previous: ModelActionState,
  formData: FormData,
): Promise<ModelActionState> {
  const denied = await actor();
  if (denied) return denied;

  const intent = readText(formData, "intent");
  if (intent === "retire") {
    const modelId = readText(formData, "modelId");
    if (modelId === "") return { message: "That catalog row could not be found." };
    try {
      await retireModelCatalog(modelId);
      revalidatePath("/admin/models");
      return { message: "Retired the catalog row." };
    } catch (error) {
      return failure(error);
    }
  }

  if (intent !== "save") return { message: initialFailure };

  const latestAmountUsd = readOptionalNumber(formData, "latestAmountUsd");
  if (latestAmountUsd === undefined) return { message: "Enter a provider cost that is zero or more." };
  const creditPrice = readOptionalNumber(formData, "creditPrice");
  if (creditPrice === undefined) return { message: "Enter a credit price that is zero or more." };
  const inputTemplate = parseTemplate(readText(formData, "inputTemplate"));
  if (!inputTemplate) return { message: "Paste the request body as a JSON object." };

  const parsed = saveSchema.safeParse({
    modelId: readText(formData, "modelId"),
    providerId: readText(formData, "providerId"),
    displayName: readText(formData, "displayName"),
    modality: readText(formData, "modality"),
    tier: readText(formData, "tier"),
    endpoint: readText(formData, "endpoint"),
    latestAmountUsd: roundMoney(latestAmountUsd, 6),
    creditPrice: roundMoney(creditPrice, 4),
    live: formData.get("live") === "on",
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path[0]);
    if (fields.includes("providerId")) return { message: "Choose a provider." };
    if (fields.includes("displayName")) return { message: "Enter a display name." };
    if (fields.includes("modality")) return { message: "Choose a modality." };
    if (fields.includes("tier")) return { message: "Choose draft or final." };
    if (fields.includes("endpoint")) return { message: "Enter an endpoint without spaces." };
    if (fields.includes("latestAmountUsd")) return { message: "Enter a provider cost that is zero or more." };
    if (fields.includes("creditPrice")) return { message: "Enter a credit price that is zero or more." };
    return { message: initialFailure };
  }

  if (
    !acceptsLiveCreditPrice({
      live: parsed.data.live,
      creditPrice: parsed.data.creditPrice,
      latestAmountUsd: parsed.data.latestAmountUsd,
    })
  ) {
    return { message: "A live credit price has to be above the stored cost." };
  }

  try {
    await saveModelCatalog({
      ...parsed.data,
      live: parsed.data.live,
      inputTemplate,
    });
    revalidatePath("/admin/models");
    return { message: "Saved the catalog row." };
  } catch (error) {
    return failure(error);
  }
}

export async function saveRoutes(
  _previous: ModelActionState,
  formData: FormData,
): Promise<ModelActionState> {
  const denied = await actor();
  if (denied) return denied;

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
