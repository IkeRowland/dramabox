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
  speechNote?: string;
  speechSample?: string;
  placeId?: string | null;
  siteId?: string | null;
  side?: SceneSide | null;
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

export function readyTotalText(linkedCount: number): string {
  const count = Number.isFinite(linkedCount) && linkedCount > 0 ? Math.trunc(linkedCount) : 0;
  if (count === 0) return readyTotalLabel;
  return `0/${count} ready`;
}

export function extractingStatus(kind: ExtractKind): string {
  if (kind === "character") return "Extracting characters.";
  if (kind === "scene") return "Extracting scenes.";
  return "Extracting props.";
}
export const emptyField = "—";
export const groupCountLabel = "0";
export const addAssetLabel = "Add";
export const generateAssetLabel = "Generate";
export const uploadAssetLabel = "Upload";

export const assetActionDisabledSuffix = " is unavailable until extraction can run.";
export const addAssetDisabledSuffix = " is unavailable until an asset can be added.";
export const cardActionDisabledSuffix = " is unavailable until an asset exists.";

export const assetToolbar = [
  { label: "Re-extract characters", accent: false },
  { label: "Re-extract scenes", accent: false },
  { label: "Re-extract props", accent: false },
  { label: "Batch characters", accent: true },
  { label: "Batch scenes", accent: true },
  { label: "Batch props", accent: true },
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
