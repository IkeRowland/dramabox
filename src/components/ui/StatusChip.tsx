import { statusChipLabel, type StatusChipStatus } from "./status-chip-label";

const tone: Record<StatusChipStatus, string> = {
  "not-started": "text-text-muted",
  "in-progress": "text-success",
  completed: "text-success",
  pending: "text-warning",
  generating: "text-warning",
  ready: "text-success",
  failed: "text-danger",
  blocked: "text-danger",
};

export function StatusChip({ status }: { status: StatusChipStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-pill bg-raised-3 px-2.5 py-1 text-xs font-medium ${tone[status]}`}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      {statusChipLabel(status)}
    </span>
  );
}
