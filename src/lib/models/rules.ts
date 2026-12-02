export const modelModalities = ["chat", "image", "video", "voice", "lipsync"] as const;
export type ModelModality = (typeof modelModalities)[number];

export const modelTiers = ["draft", "final"] as const;
export type ModelTier = (typeof modelTiers)[number];

export const modelTasks = [
  { stage: "rewrite", label: "Rewrite", modality: "chat" },
  { stage: "extract", label: "Extract", modality: "image" },
  { stage: "sheet", label: "Sheet", modality: "image" },
  { stage: "still", label: "Still", modality: "image" },
  { stage: "motion", label: "Motion", modality: "video" },
  { stage: "video", label: "Video", modality: "video" },
  { stage: "voice", label: "Voice", modality: "voice" },
  { stage: "lipsync", label: "Lip-sync", modality: "lipsync" },
] as const;

export type ModelTaskStage = (typeof modelTasks)[number]["stage"];

export type RewriteDraftCandidate = {
  id: string;
  modality: string;
  tier: string;
  retired: boolean;
  endpoint: string;
  creditPrice: number | null;
  latestAmountUsd: number | null;
};

export type RouteChoiceRow = {
  id: string;
  modality: string;
  displayName: string;
  liveEnabled: boolean;
  retiredAt: string | null;
};

export type StudioRouteName = {
  stage: string;
  tier: string;
  displayName: string | null;
  retired: boolean;
};

export type StudioModelNames = {
  text: { draft: string | null; final: string | null };
  image: { draft: string | null; final: string | null };
  video: { draft: string | null; final: string | null };
};

const studioStages = {
  text: ["rewrite"],
  image: ["extract", "sheet", "still"],
  video: ["motion", "video"],
} as const;

export function modalityForTask(stage: string): ModelModality | null {
  const task = modelTasks.find((item) => item.stage === stage);
  return task ? task.modality : null;
}

export function roundMoney(value: number | null, places: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function acceptsLiveCreditPrice(input: {
  live: boolean;
  creditPrice: number | null;
  latestAmountUsd: number | null;
}): boolean {
  if (!input.live) return true;
  const price = input.creditPrice;
  if (price === null || !Number.isFinite(price)) return false;
  const cost = input.latestAmountUsd;
  if (cost === null) return true;
  if (!Number.isFinite(cost)) return false;
  return price > cost;
}

export function selectRewriteDraftCatalog<T extends RewriteDraftCandidate>(
  rows: readonly T[],
  routeModelId: string | null,
): T | null {
  if (routeModelId) {
    return (
      rows.find(
        (row) =>
          row.id === routeModelId &&
          row.modality === "chat" &&
          !row.retired &&
          row.endpoint.trim() !== "",
      ) ?? null
    );
  }

  const matches = rows.filter(
    (row) => row.modality === "chat" && row.tier === "draft" && !row.retired,
  );
  if (matches.length !== 1) return null;
  return matches[0] ?? null;
}

export function routeChoices(
  rows: readonly RouteChoiceRow[],
  modality: string,
  selectedId: string | null,
): { id: string; label: string }[] {
  const choices = rows
    .filter(
      (row) =>
        row.modality === modality &&
        row.liveEnabled &&
        row.retiredAt === null &&
        row.displayName.trim() !== "",
    )
    .map((row) => ({ id: row.id, label: row.displayName.trim() }));

  if (selectedId && !choices.some((choice) => choice.id === selectedId)) {
    const selected = rows.find((row) => row.id === selectedId);
    if (selected) {
      const name = selected.displayName.trim();
      choices.push({ id: selected.id, label: name === "" ? "Saved row" : name });
    }
  }

  return choices;
}

export function pillFace(
  draftName: string | null,
  finalName: string | null,
  placeholder: string,
): string {
  const draft = draftName?.trim() ?? "";
  if (draft !== "") return draft;
  const finalLabel = finalName?.trim() ?? "";
  if (finalLabel !== "") return finalLabel;
  return placeholder;
}

function tierLabel(routes: readonly StudioRouteName[], stages: readonly string[], tier: ModelTier): string | null {
  const names: string[] = [];
  for (const stage of stages) {
    const match = routes.find((route) => route.stage === stage && route.tier === tier && !route.retired);
    const name = match?.displayName?.trim() ?? "";
    if (name !== "" && !names.includes(name)) names.push(name);
  }
  if (names.length === 0) return null;
  return names.join(" · ");
}

export function studioModelNames(routes: readonly StudioRouteName[]): StudioModelNames {
  return {
    text: {
      draft: tierLabel(routes, studioStages.text, "draft"),
      final: tierLabel(routes, studioStages.text, "final"),
    },
    image: {
      draft: tierLabel(routes, studioStages.image, "draft"),
      final: tierLabel(routes, studioStages.image, "final"),
    },
    video: {
      draft: tierLabel(routes, studioStages.video, "draft"),
      final: tierLabel(routes, studioStages.video, "final"),
    },
  };
}
