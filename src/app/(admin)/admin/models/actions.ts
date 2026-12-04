"use server";

import { revalidatePath } from "next/cache";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { customerCredits } from "../../../../lib/billing/markup";
import { readMuapiCatalog } from "../../../../lib/models/connect";
import {
  listedCost,
  productionPlan,
  slotEndpoint,
  slotQuote,
  planSlotOf,
} from "../../../../lib/models/plan";
import { promptTemplate } from "../../../../lib/models/setup";
import {
  loadModelConsole,
  ModelStoreError,
  saveModelCatalog,
  saveTaskRoute,
} from "../../../../lib/models/store";
import { probeProvider } from "../../../../lib/providers/credentials";
import {
  ProviderStoreError,
  listProviders,
  openStoredProviderKey,
  replaceProviderCredential,
} from "../../../../lib/providers/store";

export type ModelActionState = {
  message: string;
} | null;

const initialFailure = "That action could not be completed.";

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
  if (code === "unknown_provider") return "MuAPI and Grok must both be available.";
  if (code === "invalid_display_name") return "That model could not be saved.";
  if (code === "invalid_modality") return "That model could not be saved.";
  if (code === "invalid_tier") return "That model could not be saved.";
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

function readMarkup(formData: FormData): number | null {
  const raw = readText(formData, "markupPercent");
  if (raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1000) return null;
  return Math.round(value * 100) / 100;
}

export async function saveProviderPlan(
  _previous: ModelActionState,
  formData: FormData,
): Promise<ModelActionState> {
  const signedIn = await actor();
  if (signedIn === null || !("userId" in signedIn)) return signedIn;

  const markupPercent = readMarkup(formData);
  if (markupPercent === null) return { message: "Enter a markup percent from 0 to 1000." };

  let providers: Awaited<ReturnType<typeof listProviders>>;
  let current: Awaited<ReturnType<typeof loadModelConsole>>;
  try {
    [providers, current] = await Promise.all([listProviders(), loadModelConsole()]);
  } catch (error) {
    return failure(error);
  }

  const muapi = providers.find((provider) => provider.id === "muapi");
  const grok = providers.find((provider) => provider.id === "grok");
  if (!muapi || !grok) return { message: "MuAPI and Grok must both be available." };

  const secrets = {
    muapi: readText(formData, "muapiSecret"),
    grok: readText(formData, "grokSecret"),
  };
  if ((secrets.muapi !== "" && secrets.muapi.length < 8) || (secrets.grok !== "" && secrets.grok.length < 8)) {
    return { message: "Paste a key." };
  }

  let muapiSecret = secrets.muapi;
  let grokSecret = secrets.grok;
  try {
    if (muapiSecret === "") {
      const opened = await openStoredProviderKey(muapi.id);
      if (!opened.ok) return { message: "Paste the MuAPI key." };
      muapiSecret = opened.secret;
    }
    if (grokSecret === "") {
      const opened = await openStoredProviderKey(grok.id);
      if (!opened.ok) return { message: "Paste the Grok key." };
      grokSecret = opened.secret;
    }
  } catch (error) {
    return failure(error);
  }

  const [muapiOffer, grokProbe] = await Promise.all([
    readMuapiCatalog({ name: muapi.name, baseUrl: muapi.baseUrl, secret: muapiSecret }),
    probeProvider({
      providerId: grok.id,
      name: grok.name,
      kind: grok.kind,
      baseUrl: grok.baseUrl,
      authScheme: grok.authScheme,
      secret: grokSecret,
    }),
  ]);
  if (!muapiOffer.ok) return { message: muapiOffer.message };
  if (!grokProbe.ok) return { message: grokProbe.message };

  if (secrets.muapi !== "" || secrets.grok !== "") {
    try {
      if (secrets.muapi !== "") {
        await replaceProviderCredential({
          actorUserId: signedIn.userId,
          providerId: muapi.id,
          baseUrl: muapi.baseUrl,
          authScheme: muapi.authScheme,
          secret: secrets.muapi,
          keyMode: muapiOffer.keyMode,
        });
      }
      if (secrets.grok !== "") {
        await replaceProviderCredential({
          actorUserId: signedIn.userId,
          providerId: grok.id,
          baseUrl: grok.baseUrl,
          authScheme: grok.authScheme,
          secret: secrets.grok,
          keyMode: null,
        });
      }
    } catch (error) {
      return failure(error);
    }
  }

  const savedIds = new Map<string, string>();
  try {
    for (const slot of productionPlan) {
      const provider = slot.providerId === "muapi" ? muapi : grok;
      const endpoint = slotEndpoint(slot, provider.baseUrl);
      if (!endpoint) return { message: `${slot.displayName} could not be saved.` };
      const liveUsd = slot.providerId === "muapi" ? listedCost(muapiOffer.models, slot.modelSlug) : null;
      const quote = slotQuote(slot, liveUsd);
      const credits = customerCredits(quote.usd, markupPercent);
      if (credits === null) return { message: `${slot.displayName} could not be priced.` };
      const existing = current.rows.find(
        (row) => row.retiredAt === null && planSlotOf(row.inputTemplate) === slot.slot,
      );
      const modelId = await saveModelCatalog({
        modelId: existing?.id ?? "",
        providerId: provider.id,
        displayName: slot.displayName,
        modality: slot.modality,
        tier: slot.tier,
        endpoint,
        latestAmountUsd: quote.usd,
        creditPrice: credits,
        live: true,
        inputTemplate: {
          ...promptTemplate(slot.modelSlug, endpoint),
          markupPercent,
          providerCostUsd: quote.usd,
          chargeUnit: quote.unit,
          planSlot: slot.slot,
        },
      });
      savedIds.set(slot.slot, modelId);
    }

    for (const slot of productionPlan) {
      const modelId = savedIds.get(slot.slot);
      if (!modelId) return { message: `${slot.displayName} could not be saved.` };
      for (const stage of slot.stages) {
        await saveTaskRoute({ stage, tier: slot.tier, modelId });
      }
    }
  } catch (error) {
    return failure(error);
  }

  revalidatePath("/admin/models");
  revalidatePath("/admin/providers");
  return { message: `${muapiOffer.message} ${grokProbe.message} Saved the draft and approved models.` };
}
