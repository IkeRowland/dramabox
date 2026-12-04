import type { ModelModality } from "./rules";
import type { KeyMode } from "../providers/credentials";

/** Sandbox jobs refuse a blank price. This stays above a blank provider cost. */
export const testingCreditPrice = 0.0001;

export const modalityLabels: Record<ModelModality, string> = {
  chat: "Chat",
  image: "Image",
  video: "Video",
  voice: "Voice",
  lipsync: "Lip-sync",
};

const chatPreference = ["grok-4.7", "grok-4", "grok-3", "latest"];

export type ListedModel = {
  id: string;
  endpoint: string;
  modality: ModelModality;
  promptOnly: boolean;
  costUsd: number | null;
  unit: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function usdCost(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function entries(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (!isRecord(body)) return [];
  if (Array.isArray(body.data)) return body.data;
  if (Array.isArray(body.models)) return body.models;
  if (Array.isArray(body.results)) return body.results;
  return [];
}

export function promptTemplate(modelId: string, call: string): Record<string, unknown> {
  return {
    required: ["prompt"],
    properties: { prompt: { type: "string" } },
    model: modelId,
    call,
  };
}

export function muapiKeyMode(body: unknown): KeyMode | null {
  const record = isRecord(body) && isRecord(body.data) ? body.data : body;
  if (!isRecord(record)) return null;
  if (record.environment === "sandbox" || record.is_test === true) return "sandbox";
  if (record.environment === "production" || record.is_test === false) return "production";
  return null;
}

export function muapiEndpoint(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "" || /\s/.test(trimmed) || trimmed.length > 300) return null;
  if (trimmed.startsWith("https://") || trimmed.startsWith("/")) return trimmed;
  return `/api/v1/${trimmed}`;
}

function nativeModality(item: Record<string, unknown>): ModelModality | null {
  const blob = [text(item.category), text(item.group_of), text(item.family), text(item.name), text(item.endpoint)]
    .join(" ")
    .toLowerCase();
  if (blob.includes("lip")) return "lipsync";
  if (blob.includes("video")) return "video";
  if (/\b(voice|speech|audio|music|tts)\b/.test(blob)) return "voice";
  if (blob.includes("image")) return "image";
  if (blob.includes("text") || text(item.family).toLowerCase() === "llm") return "chat";
  return null;
}

export function muapiModels(body: unknown): ListedModel[] {
  const listed: ListedModel[] = [];
  for (const entry of entries(body)) {
    if (!isRecord(entry)) continue;
    if (entry.is_enabled === false || entry.is_coming_soon === true) continue;
    const modality = nativeModality(entry);
    const raw = text(entry.endpoint) || text(entry.name) || text(entry.id);
    const endpoint = muapiEndpoint(raw);
    const id = text(entry.id) || text(entry.name) || raw;
    if (!modality || !endpoint || id === "") continue;
    const required = entry.required_fields;
    const dynamic = entry.dynamic_pricing === true;
    listed.push({
      id,
      endpoint,
      modality,
      promptOnly: Array.isArray(required) && required.length === 1 && required[0] === "prompt",
      costUsd: usdCost(entry.cost),
      unit: dynamic ? "starting catalog price, final bill can differ" : "per call",
    });
  }
  return listed;
}

export function compatibleModels(body: unknown, modality: ModelModality, call: string): ListedModel[] {
  const listed: ListedModel[] = [];
  for (const entry of entries(body)) {
    if (typeof entry === "string") {
      const id = entry.trim();
      if (id === "") continue;
      listed.push({ id, endpoint: call, modality, promptOnly: modality === "chat", costUsd: null, unit: null });
      continue;
    }
    if (!isRecord(entry)) continue;
    const id = text(entry.id) || text(entry.name) || text(entry.voice_id);
    if (id === "") continue;
    listed.push({
      id,
      endpoint: call,
      modality,
      promptOnly: modality === "chat",
      costUsd: usdCost(entry.cost),
      unit: entry.cost == null ? null : "per call",
    });
  }
  return listed;
}

function preferred(models: readonly ListedModel[], modality: ModelModality): ListedModel | null {
  const matches = models.filter((model) => model.modality === modality);
  if (matches.length === 0) return null;
  const promptMatches = matches.filter((model) => model.promptOnly);
  const pool = promptMatches.length > 0 ? promptMatches : matches;
  if (modality === "chat") {
    for (const name of chatPreference) {
      const found = pool.find((model) => model.id === name);
      if (found) return found;
    }
  }
  return [...pool].sort((left, right) => left.id.localeCompare(right.id))[0] ?? null;
}

export function pickModel(models: readonly ListedModel[], modality: ModelModality): ListedModel | null {
  return preferred(models, modality);
}

export function grokRoot(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return base.endsWith("/v1") ? base : `${base}/v1`;
}

export function grokCall(baseUrl: string, modality: ModelModality): string | null {
  const root = grokRoot(baseUrl);
  if (modality === "chat") return `${root}/responses`;
  if (modality === "image") return `${root}/images/generations`;
  if (modality === "video") return `${root}/videos/generations`;
  if (modality === "voice") return `${root}/tts`;
  return null;
}

function grokKind(item: Record<string, unknown>): ModelModality | "skip" {
  const id = text(item.id).toLowerCase();
  if (id.includes("lip")) return "lipsync";
  if (id.includes("video")) return "video";
  if (/voice|tts|transcribe/.test(id)) return "voice";
  if (item.image_price != null || /image|imagine/.test(id)) return "image";
  if (
    typeof item.prompt_text_token_price === "number" ||
    typeof item.completion_text_token_price === "number" ||
    item.image_price == null
  ) {
    return "chat";
  }
  return "skip";
}

export function grokModels(body: unknown, listedAs: ModelModality | "mixed", call: string): ListedModel[] {
  const listed: ListedModel[] = [];
  for (const entry of entries(body)) {
    if (!isRecord(entry)) continue;
    const id = text(entry.id);
    if (id === "") continue;
    const modality = listedAs === "mixed" ? grokKind(entry) : listedAs;
    if (modality === "skip") continue;
    listed.push({ id, endpoint: call, modality, promptOnly: modality === "chat", costUsd: null, unit: null });
  }
  return listed;
}

export function voiceIds(body: unknown, call: string): ListedModel[] {
  if (!isRecord(body)) return compatibleModels(body, "voice", call);
  if (Array.isArray(body.voices)) return compatibleModels(body.voices, "voice", call);
  return compatibleModels(body, "voice", call);
}
