import { grokStartingQuote } from "../billing/markup";
import { authHeaders, probeUrl, type AuthScheme, type KeyMode, type ProviderKind } from "../providers/credentials";
import type { ModelModality } from "./rules";
import {
  compatibleModels,
  grokCall,
  grokModels,
  grokRoot,
  modalityLabels,
  muapiEndpoint,
  muapiKeyMode,
  muapiModels,
  pickModel,
  promptTemplate,
  voiceIds,
  type ListedModel,
} from "./setup";

export type ConnectedModel = {
  ok: true;
  endpoint: string;
  inputTemplate: Record<string, unknown>;
  keyMode: KeyMode | null;
  costUsd: number | null;
  unit: string | null;
  message: string;
};

export type ConnectFailure = { ok: false; message: string };

type FetchLike = typeof fetch;

function originOf(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "https:") return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

async function getJson(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchLike,
): Promise<{ status: number; json: unknown } | null> {
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      json = null;
    }
    return { status: response.status, json };
  } catch {
    return null;
  }
}

function rejected(name: string, status: number | null): ConnectFailure {
  if (status === null) return { ok: false, message: `${name} could not be reached.` };
  if (status === 401 || status === 403) return { ok: false, message: `${name} rejected the key.` };
  return { ok: false, message: `${name} did not accept the key.` };
}

function withProviderPrice(providerId: string, model: ListedModel): ListedModel {
  if (model.costUsd != null || providerId !== "grok") return model;
  const quote = grokStartingQuote(model.id, model.modality);
  if (!quote) return model;
  return { ...model, costUsd: quote.usd, unit: quote.unit };
}

function ready(
  providerId: string,
  model: ListedModel,
  keyMode: KeyMode | null,
  message: string,
): ConnectedModel | ConnectFailure {
  const priced = withProviderPrice(providerId, model);
  const endpoint = muapiEndpoint(priced.endpoint) ?? priced.endpoint;
  if (/\s/.test(endpoint) || endpoint.length > 300) {
    return { ok: false, message: "That model could not be saved." };
  }
  return {
    ok: true,
    endpoint,
    inputTemplate: {
      ...promptTemplate(priced.id, endpoint),
      providerCostUsd: priced.costUsd,
      chargeUnit: priced.unit,
    },
    keyMode,
    costUsd: priced.costUsd,
    unit: priced.unit,
    message,
  };
}

export async function readMuapiCatalog(input: {
  name: string;
  baseUrl: string;
  secret: string;
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; keyMode: KeyMode; models: ListedModel[]; message: string } | ConnectFailure> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const origin = originOf(input.baseUrl);
  if (!origin) return { ok: false, message: `${input.name} could not be reached.` };
  const headers = authHeaders("muapi", "x-api-key", input.secret);
  const info = await getJson(`${origin}/api/v1/key/info`, headers, fetchImpl);
  if (!info || info.status !== 200) return rejected(input.name, info?.status ?? null);
  const keyMode = muapiKeyMode(info.json);
  if (!keyMode) return { ok: false, message: "MuAPI did not identify this key as sandbox or production." };
  const native = await getJson(`${origin}/api/v1/models`, headers, fetchImpl);
  const models = native && native.status === 200 ? muapiModels(native.json) : [];
  const message =
    keyMode === "sandbox"
      ? "MuAPI accepted the sandbox key."
      : "MuAPI accepted the production key. Sandbox jobs will not spend it.";
  return { ok: true, keyMode, models, message };
}

async function connectMuapi(input: {
  name: string;
  baseUrl: string;
  secret: string;
  modality: ModelModality;
  fetchImpl: FetchLike;
}): Promise<ConnectedModel | ConnectFailure> {
  const origin = originOf(input.baseUrl);
  if (!origin) return { ok: false, message: `${input.name} could not be reached.` };
  const nativeHeaders = authHeaders("muapi", "x-api-key", input.secret);
  const info = await getJson(`${origin}/api/v1/key/info`, nativeHeaders, input.fetchImpl);
  if (!info || info.status !== 200) return rejected(input.name, info?.status ?? null);
  const keyMode = muapiKeyMode(info.json);
  if (!keyMode) return { ok: false, message: "MuAPI did not identify this key as sandbox or production." };

  const native = await getJson(`${origin}/api/v1/models`, nativeHeaders, input.fetchImpl);
  const nativePick = native && native.status === 200 ? pickModel(muapiModels(native.json), input.modality) : null;
  if (nativePick) {
    const message =
      keyMode === "sandbox"
        ? "MuAPI accepted the sandbox key."
        : "MuAPI accepted the production key. Sandbox jobs will not spend it.";
    return ready("muapi", nativePick, keyMode, message);
  }

  if (input.modality === "chat" || input.modality === "image") {
    const type = input.modality === "chat" ? "text" : "image";
    const call =
      input.modality === "chat" ? `${origin}/v1/chat/completions` : `${origin}/v1/images/generations`;
    const compatible = await getJson(
      `${origin}/v1/models?type=${type}`,
      authHeaders("muapi", "bearer", input.secret),
      input.fetchImpl,
    );
    const pick =
      compatible && compatible.status === 200
        ? pickModel(compatibleModels(compatible.json, input.modality, call), input.modality)
        : null;
    if (pick) {
      const message =
        keyMode === "sandbox"
          ? "MuAPI accepted the sandbox key."
          : "MuAPI accepted the production key. Sandbox jobs will not spend it.";
      return ready("muapi", pick, keyMode, message);
    }
  }

  return { ok: false, message: `MuAPI has no ${modalityLabels[input.modality].toLowerCase()} model for this key.` };
}

async function connectGrok(input: {
  name: string;
  baseUrl: string;
  secret: string;
  modality: ModelModality;
  fetchImpl: FetchLike;
}): Promise<ConnectedModel | ConnectFailure> {
  const root = grokRoot(input.baseUrl);
  const headers = authHeaders("grok", "bearer", input.secret);
  const listed = await getJson(`${root}/models`, headers, input.fetchImpl);
  if (!listed || listed.status !== 200) return rejected(input.name, listed?.status ?? null);

  const call = grokCall(input.baseUrl, input.modality);
  if (!call) return { ok: false, message: "xAI Grok has no lip-sync model." };

  const fromGeneral = pickModel(grokModels(listed.json, "mixed", call), input.modality);
  if (fromGeneral) return ready("grok", fromGeneral, null, "xAI Grok accepted the key.");

  const specificPath =
    input.modality === "chat"
      ? "/language-models"
      : input.modality === "image"
        ? "/image-generation-models"
        : input.modality === "video"
          ? "/video-generation-models"
          : null;
  if (specificPath) {
    const specific = await getJson(`${root}${specificPath}`, headers, input.fetchImpl);
    const pick =
      specific && specific.status === 200
        ? pickModel(grokModels(specific.json, input.modality, call), input.modality)
        : null;
    if (pick) return ready("grok", pick, null, "xAI Grok accepted the key.");
  }

  if (input.modality === "voice") {
    const voices = await getJson(`${root}/tts/voices`, headers, input.fetchImpl);
    const pick = voices && voices.status === 200 ? pickModel(voiceIds(voices.json, call), "voice") : null;
    if (pick) return ready("grok", pick, null, "xAI Grok accepted the key.");
  }

  return {
    ok: false,
    message: `xAI Grok has no ${modalityLabels[input.modality].toLowerCase()} model for this key.`,
  };
}

export async function connectProviderModel(input: {
  providerId: string;
  name: string;
  baseUrl: string;
  authScheme: AuthScheme;
  modality: ModelModality;
  secret: string;
  fetchImpl?: FetchLike;
}): Promise<ConnectedModel | ConnectFailure> {
  const fetchImpl = input.fetchImpl ?? fetch;
  if (input.providerId === "muapi") {
    return connectMuapi({
      name: input.name,
      baseUrl: input.baseUrl,
      secret: input.secret,
      modality: input.modality,
      fetchImpl,
    });
  }
  if (input.providerId === "grok") {
    return connectGrok({
      name: input.name,
      baseUrl: input.baseUrl,
      secret: input.secret,
      modality: input.modality,
      fetchImpl,
    });
  }

  const kind: ProviderKind = input.providerId.startsWith("custom-") ? "custom" : "built_in";
  const headers = authHeaders(input.providerId, input.authScheme, input.secret);
  const probed = await getJson(probeUrl(input.providerId, input.baseUrl, kind), headers, fetchImpl);
  if (!probed || probed.status !== 200) return rejected(input.name, probed?.status ?? null);
  const endpoint = genericCall(input.providerId, input.baseUrl, input.modality);
  return ready(
    input.providerId,
    {
      id: input.name,
      endpoint,
      modality: input.modality,
      promptOnly: input.modality === "chat",
      costUsd: null,
      unit: null,
    },
    null,
    `${input.name} accepted the key.`,
  );
}

function genericCall(providerId: string, baseUrl: string, modality: ModelModality): string {
  const base = baseUrl.replace(/\/+$/, "");
  if (providerId === "openai" && modality === "chat") return `${base}/chat/completions`;
  if (providerId === "openai" && modality === "image") return `${base}/images/generations`;
  if (providerId === "gemini" && modality === "chat") return `${base}/v1beta/openai/chat/completions`;
  return base;
}
