export type BatchKind = "character" | "scene" | "prop";

export type BatchCandidate = {
  id: string;
  name: string;
  kind: BatchKind;
  prompt: string;
  promptStale?: boolean;
  sheetApprovedAt?: string | null;
  files?: readonly { role: string; approved: boolean }[];
  sceneNumber?: string | null;
};

export const batchStillTitle = "Generate stills";
export const batchImageModel = "Grok Imagine Image 2.0";
export const batchBillLine = "xAI bills your Grok account.";
export const planRefusal = "A plan is required.";
export const keyRefusal = "A Grok key is required.";
export const capRefusal = "Too many jobs are already running.";
export const openFactsRefusalPrefix = "Decide the open facts first.";

const stopRefusals = new Set([planRefusal, keyRefusal, capRefusal]);

export function batchCountLine(count: number): string {
  const shown = Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
  if (shown === 1) return "1 still will start.";
  return `${shown} stills will start.`;
}

export function batchEligible(assets: readonly BatchCandidate[], kind: BatchKind): BatchCandidate[] {
  return assets
    .filter((asset) => asset.kind === kind && assetCanStart(asset))
    .slice()
    .sort(byName);
}

export function planBatchStarts(
  assets: readonly { id: string; name: string }[],
  running: number,
  cap: number,
): { start: string[]; unstarted: string[] } {
  const ordered = assets.slice().sort(byName);
  const slots =
    Number.isFinite(running) && Number.isFinite(cap) ? Math.max(0, Math.trunc(cap) - Math.max(0, Math.trunc(running))) : 0;
  return {
    start: ordered.slice(0, slots).map((asset) => asset.id),
    unstarted: ordered.slice(slots).map((asset) => asset.id),
  };
}

export function cancelledBatchIds(): readonly string[] {
  return [];
}

export function batchRefusalStops(message: string): boolean {
  return stopRefusals.has(message);
}

export function batchRefusalSkips(message: string): boolean {
  return message.startsWith(openFactsRefusalPrefix);
}

export async function runBatch(
  ids: readonly string[],
  post: (id: string) => Promise<{ ok: true; jobId: string } | { ok: false; message: string }>,
): Promise<{ started: string[]; refusal: string | null }> {
  const started: string[] = [];
  for (const id of ids) {
    const result = await post(id);
    if (result.ok) {
      started.push(id);
      continue;
    }
    if (batchRefusalSkips(result.message)) continue;
    return { started, refusal: result.message };
  }
  return { started, refusal: null };
}

function assetCanStart(asset: BatchCandidate): boolean {
  if (asset.prompt.trim() === "" || asset.promptStale === true) return false;
  if (asset.kind === "character") {
    return !(typeof asset.sheetApprovedAt === "string" && asset.sheetApprovedAt !== "");
  }
  return !(asset.files ?? []).some((file) => file.role === "still" && file.approved);
}

function byName(left: { id: string; name: string }, right: { id: string; name: string }): number {
  if (left.name < right.name) return -1;
  if (right.name < left.name) return 1;
  if (left.id < right.id) return -1;
  if (right.id < left.id) return 1;
  return 0;
}
