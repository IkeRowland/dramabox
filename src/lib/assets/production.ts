import type { ExtractKind } from "../domain/job";

export const assetTitle = "Asset production";
export const readyTotalLabel = "0/0 ready";

export type SceneSide = "interior" | "exterior";

export type LinkedAsset = {
  id: string;
  kind: ExtractKind;
  name: string;
  facts: Record<string, string>;
  prompt: string;
  promptStale?: boolean;
  promptFailure?: string;
  pictureFailure?: string;
  pictureBusy?: boolean;
  activityStartedAt?: string;
  previewUrl?: string;
  speechNote?: string;
  speechSample?: string;
  placeId?: string | null;
  siteId?: string | null;
  side?: SceneSide | null;
  sceneNumber?: string | null;
  sheetApprovedAt?: string | null;
  files?: readonly {
    id: string;
    role: "front" | "angle" | "still" | "voice_sample";
    storagePath: string;
    approved: boolean;
  }[];
  favorite?: boolean;
};

export type PlaceSummary = {
  id: string;
  name: string;
  light: string;
  ground: string;
  movement: string;
  distinguish: string;
};

export type SiteSummary = {
  id: string;
  placeId: string;
  name: string;
  kind: "home" | "public";
  materials: string;
  condition: string;
};

export type OpenBlank = {
  id: string;
  assetId: string;
  field: string;
};

export const whichCityQuestion = "Which city is this?";
export const insideOutsideQuestion = "Inside or outside?";
export const insideChoice = "Inside";
export const outsideChoice = "Outside";

export const buildPromptLabel = "Build prompt";
export const buildingPromptStatus = "Building the still prompt.";
export const makingPictureStatus = "Making the picture.";
export const pictureVoiceLabel = "Picture and voice";

export function cardNextStep(input: {
  prompt: string;
  promptStale?: boolean;
  blankCount: number;
  ready: boolean;
}): string {
  if (input.blankCount > 0) return "Next: answer the question on this card, then click Build prompt.";
  if (input.prompt.trim() === "" || input.promptStale === true) {
    return "Next: click Build prompt. It writes the picture. You do not have to type it.";
  }
  if (!input.ready) return "Next: click Generate to make the picture.";
  return "This picture is ready.";
}

export function readyCharacterCount(
  assets: readonly { kind: string; sheetApprovedAt?: string | null }[],
): number {
  return assets.filter(
    (asset) => asset.kind === "character" && typeof asset.sheetApprovedAt === "string" && asset.sheetApprovedAt !== "",
  ).length;
}

export function assetIsReady(asset: {
  kind: string;
  sheetApprovedAt?: string | null;
  files?: readonly { role: string; approved: boolean }[];
}): boolean {
  if (asset.kind === "character") {
    return typeof asset.sheetApprovedAt === "string" && asset.sheetApprovedAt !== "";
  }
  if (asset.kind === "scene" || asset.kind === "prop") {
    return (asset.files ?? []).some((file) => file.role === "still" && file.approved);
  }
  return false;
}

export function readyLibraryCount(assets: readonly Parameters<typeof assetIsReady>[0][]): number {
  return assets.filter(assetIsReady).length;
}

export function readyTotalText(linkedCount: number, readyCount = 0): string {
  const count = Number.isFinite(linkedCount) && linkedCount > 0 ? Math.trunc(linkedCount) : 0;
  const ready = Number.isFinite(readyCount) && readyCount > 0 ? Math.trunc(readyCount) : 0;
  if (count === 0) return readyTotalLabel;
  return `${Math.min(ready, count)}/${count} ready`;
}

export const generateSheetConfirm = "Generate with Grok Imagine Image 2.0. xAI bills your Grok account.";
export const sheetRequiredCopy = "A sheet is required.";

export function extractingStatus(kind: ExtractKind): string {
  if (kind === "character") return "Extracting characters.";
  if (kind === "scene") return "Extracting scenes.";
  return "Extracting props.";
}
export const emptyField = "—";
export const outOfDatePrompt = "Out of date.";
export const groupCountLabel = "0";
export const addAssetLabel = "Add";
export const generateAssetLabel = "Generate";
export const uploadAssetLabel = "Upload";

export const assetActionDisabledSuffix = " is unavailable until extraction can run.";
export const addAssetDisabledSuffix = " is unavailable until an asset can be added.";
export const cardActionDisabledSuffix = " is unavailable until an asset exists.";

export const buildAssetsLabel = "Build assets";
export const buildingAssetsStatus = "Building assets.";
export const buildAssetsConfirm = "Build assets with Grok 4.7. xAI bills your Grok account.";

export const assetToolbar = [
  { label: "Build all assets", accent: true, rebuild: false },
  { label: "Re-build all assets", accent: false, rebuild: true },
] as const;

export const assetGroups = [
  { id: "characters", label: "Characters", icon: "person" },
  { id: "scenes", label: "Scenes", icon: "pin" },
  { id: "props", label: "Props", icon: "cube" },
] as const;

export type AssetGroupIcon = (typeof assetGroups)[number]["icon"];

export function assetActionName(label: string, suffix: string): string {
  return `${label}${suffix}`;
}
