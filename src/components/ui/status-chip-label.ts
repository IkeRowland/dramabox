export const statusChipLabels = {
  "not-started": "Not started",
  "in-progress": "In progress",
  completed: "Completed",
  pending: "Pending",
  generating: "Generating",
  ready: "Ready",
  failed: "Failed",
  blocked: "Blocked",
} as const;

export type StatusChipStatus = keyof typeof statusChipLabels;

export function statusChipLabel(status: StatusChipStatus): string {
  return statusChipLabels[status];
}
