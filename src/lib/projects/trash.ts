export const trashRetentionDays = 30;

export function daysUntilTrashDelete(trashedAt: string, now: number): number {
  const trashed = Date.parse(trashedAt);
  if (Number.isNaN(trashed)) return trashRetentionDays;
  const deadline = trashed + trashRetentionDays * 24 * 60 * 60 * 1000;
  return Math.max(0, Math.ceil((deadline - now) / (24 * 60 * 60 * 1000)));
}

export function trashDeleteLabel(trashedAt: string): string {
  const trashed = Date.parse(trashedAt);
  if (Number.isNaN(trashed)) return "Deletes after 30 days.";
  const deadline = new Date(trashed + trashRetentionDays * 24 * 60 * 60 * 1000);
  const formatted = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(deadline);
  return `Deletes on ${formatted}`;
}

export function toggleSelected(selected: ReadonlySet<string>, id: string, checked: boolean): Set<string> {
  const next = new Set(selected);
  if (checked) next.add(id);
  else next.delete(id);
  return next;
}

export function selectAllIds(ids: readonly string[], selected: ReadonlySet<string>): Set<string> {
  const everyVisibleSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  if (everyVisibleSelected) return new Set();
  return new Set(ids);
}
