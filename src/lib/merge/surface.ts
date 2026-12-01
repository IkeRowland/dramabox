export const filmsTitle = "Films";
export const filmCountLabel = "0";
export const filmEmptyCopy = "No film yet. Select generated shots below, then merge.";
export const shotsTitle = "Shots";
export const shotsReadyLabel = "0/0";
export const markDoneLabel = "Mark done";
export const refreshLabel = "Refresh";
export const clearSelectionLabel = "Clear selection";
export const mergeActionDisabledSuffix = " is unavailable until a generated shot exists.";

export function mergeSelectedLabel(selected: number): string {
  const count = Number.isFinite(selected) && selected > 0 ? Math.trunc(selected) : 0;
  return `Merge selected (${count})`;
}

export function mergeActionName(label: string): string {
  return `${label}${mergeActionDisabledSuffix}`;
}
