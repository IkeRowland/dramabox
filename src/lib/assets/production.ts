export const assetTitle = "Asset production";
export const readyTotalLabel = "0/0 ready";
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
