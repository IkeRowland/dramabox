import { grokStartingQuote } from "../billing/markup";
import { grokCall } from "./setup";
import { modelTasks, type ModelModality, type ModelTaskStage, type ModelTier } from "./rules";

export type PlanSlot = {
  slot: string;
  providerId: "muapi" | "grok";
  displayName: string;
  modality: ModelModality;
  tier: ModelTier;
  modelSlug: string;
  stages: readonly ModelTaskStage[];
  fallbackUsd: number;
  unit: string;
  purpose: string;
};

/**
 * Draft work stays on Grok's own API. Approved work uses MuAPI's stronger models.
 * Final rewrites, draft speech, and both lip-sync tiers are set here because the
 * task list needs a model for each of them and Grok cannot lip-sync an approved line.
 */
export const productionPlan: readonly PlanSlot[] = [
  {
    slot: "grok-rewrite",
    providerId: "grok",
    displayName: "Grok 4.7",
    modality: "chat",
    tier: "draft",
    modelSlug: "grok-4.7",
    stages: ["rewrite"],
    fallbackUsd: 0.008,
    unit: "1,000 input tokens and 1,000 output tokens",
    purpose: "Draft rewrites",
  },
  {
    slot: "grok-image",
    providerId: "grok",
    displayName: "Grok Imagine Image 2.0",
    modality: "image",
    tier: "draft",
    modelSlug: "grok-imagine-image-2.0",
    stages: ["extract", "sheet", "still"],
    fallbackUsd: 0.04,
    unit: "one 1K low image",
    purpose: "Draft sheets, extracts, and stills",
  },
  {
    slot: "grok-video",
    providerId: "grok",
    displayName: "Grok Imagine Video 1.5",
    modality: "video",
    tier: "draft",
    modelSlug: "grok-imagine-video-1.5",
    stages: ["motion", "video"],
    fallbackUsd: 0.08,
    unit: "1 second at 480p",
    purpose: "Short preview clips",
  },
  {
    slot: "grok-voice",
    providerId: "grok",
    displayName: "Grok speech",
    modality: "voice",
    tier: "draft",
    modelSlug: "grok-tts",
    stages: ["voice"],
    fallbackUsd: 0.015,
    unit: "1,000 characters of speech",
    purpose: "Draft lines",
  },
  {
    slot: "muapi-rewrite",
    providerId: "muapi",
    displayName: "Claude Fable 5.2",
    modality: "chat",
    tier: "final",
    modelSlug: "claude-fable-5-2",
    stages: ["rewrite"],
    fallbackUsd: 0.001,
    unit: "starting catalog price, final bill can differ",
    purpose: "Final rewrites",
  },
  {
    slot: "muapi-image",
    providerId: "muapi",
    displayName: "Seedream 5.0 Pro",
    modality: "image",
    tier: "final",
    modelSlug: "bytedance-seedream-5.0-pro",
    stages: ["extract", "sheet", "still"],
    fallbackUsd: 0.045,
    unit: "starting catalog price, final bill can differ",
    purpose: "Approved sheets, extracts, and stills",
  },
  {
    slot: "muapi-video",
    providerId: "muapi",
    displayName: "Seedance 2.5",
    modality: "video",
    tier: "final",
    modelSlug: "seedance-2.5-image-to-video",
    stages: ["motion", "video"],
    fallbackUsd: 1.7,
    unit: "starting catalog price for one clip, final bill can differ",
    purpose: "Final shots matched to the still",
  },
  {
    slot: "muapi-voice",
    providerId: "muapi",
    displayName: "ElevenLabs v4",
    modality: "voice",
    tier: "final",
    modelSlug: "elevenlabs-v4",
    stages: ["voice"],
    fallbackUsd: 0.08,
    unit: "starting catalog price, final bill can differ",
    purpose: "Performed lines",
  },
  {
    slot: "muapi-lipsync-draft",
    providerId: "muapi",
    displayName: "Sync lip-sync",
    modality: "lipsync",
    tier: "draft",
    modelSlug: "sync-lipsync",
    stages: ["lipsync"],
    fallbackUsd: 0.04,
    unit: "starting catalog price, final bill can differ",
    purpose: "Lip-sync onto the approved line",
  },
  {
    slot: "muapi-lipsync-final",
    providerId: "muapi",
    displayName: "Sync lip-sync",
    modality: "lipsync",
    tier: "final",
    modelSlug: "sync-lipsync",
    stages: ["lipsync"],
    fallbackUsd: 0.04,
    unit: "starting catalog price, final bill can differ",
    purpose: "Lip-sync onto the approved line",
  },
];

export function planCoversEveryTask(slots: readonly PlanSlot[] = productionPlan): boolean {
  const seen = new Set<string>();
  for (const slot of slots) {
    for (const stage of slot.stages) {
      const task = modelTasks.find((item) => item.stage === stage);
      if (!task || task.modality !== slot.modality) return false;
      const key = `${stage}:${slot.tier}`;
      if (seen.has(key)) return false;
      seen.add(key);
    }
  }
  return modelTasks.every((task) =>
    (["draft", "final"] as const).every((tier) => seen.has(`${task.stage}:${tier}`)),
  );
}

export function taskLabels(stages: readonly ModelTaskStage[]): string {
  return stages
    .map((stage) => modelTasks.find((task) => task.stage === stage)?.label ?? stage)
    .join(", ");
}

export function slotEndpoint(slot: PlanSlot, baseUrl: string): string | null {
  if (slot.providerId === "grok") return grokCall(baseUrl, slot.modality);
  return `/api/v1/${slot.modelSlug}`;
}

export function slotQuote(slot: PlanSlot, liveUsd: number | null): { usd: number; unit: string } {
  if (slot.providerId === "grok") {
    const quote = grokStartingQuote(slot.modelSlug, slot.modality);
    if (quote) return quote;
  }
  if (liveUsd !== null && liveUsd > 0) return { usd: liveUsd, unit: slot.unit };
  return { usd: slot.fallbackUsd, unit: slot.unit };
}

export function listedCost(models: readonly { id: string; costUsd: number | null }[], slug: string): number | null {
  const exact = models.find((model) => model.id === slug);
  if (!exact || exact.costUsd === null || exact.costUsd <= 0) return null;
  return exact.costUsd;
}

export function planSlotOf(template: unknown): string | null {
  if (typeof template !== "object" || template === null || !("planSlot" in template)) return null;
  const value = (template as { planSlot?: unknown }).planSlot;
  return typeof value === "string" && value !== "" ? value : null;
}

export function markupFromTemplates(templates: readonly unknown[]): number {
  for (const template of templates) {
    if (typeof template !== "object" || template === null || !("markupPercent" in template)) continue;
    const value = (template as { markupPercent?: unknown }).markupPercent;
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return 50;
}
