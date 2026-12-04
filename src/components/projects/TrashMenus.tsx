"use client";

import { useState, useTransition } from "react";
import { selectAllIds, toggleSelected } from "../../lib/projects/trash";

export function menuButtonClass(selected: boolean): string {
  return selected
    ? "h-9 rounded-pill bg-white px-3 text-sm font-medium text-[#17181a]"
    : "h-9 rounded-pill px-3 text-sm text-text-muted hover:bg-raised-2 hover:text-text";
}

export function useCollectionTrash(visibleIds: readonly string[]) {
  const visibleKey = visibleIds.join("\n");
  const [trackedKey, setTrackedKey] = useState(visibleKey);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"empty" | "delete" | null>(null);
  const [pending, startTransition] = useTransition();

  if (trackedKey !== visibleKey) {
    setTrackedKey(visibleKey);
    setSelected(new Set());
    setConfirm(null);
    setError(null);
  }

  const selectedIds = visibleIds.filter((id) => selected.has(id));

  return {
    selected,
    selectedIds,
    selectedCount: selectedIds.length,
    allSelected: visibleIds.length > 0 && selectedIds.length === visibleIds.length,
    error,
    confirm,
    pending,
    toggle(id: string, checked: boolean) {
      setSelected((current) => toggleSelected(current, id, checked));
    },
    selectAll() {
      setSelected((current) => selectAllIds(visibleIds, current));
    },
    setConfirm,
    run(action: () => Promise<{ error: string | null }>) {
      setError(null);
      startTransition(async () => {
        const result = await action();
        if (result.error) setError(result.error);
        else {
          setSelected(new Set());
          setConfirm(null);
        }
      });
    },
  };
}

export function TrashMenus({
  viewingTrash,
  visibleCount,
  selectedCount,
  allSelected,
  pending,
  confirm,
  onShowTrash,
  onSelectAll,
  onTrashSelected,
  onRestoreSelected,
  onAskDeleteSelected,
  onDeleteSelected,
  onAskEmpty,
  onEmpty,
  onCancelConfirm,
}: {
  viewingTrash: boolean;
  visibleCount: number;
  selectedCount: number;
  allSelected: boolean;
  pending: boolean;
  confirm: "empty" | "delete" | null;
  onShowTrash: () => void;
  onSelectAll: () => void;
  onTrashSelected: () => void;
  onRestoreSelected: () => void;
  onAskDeleteSelected: () => void;
  onDeleteSelected: () => void;
  onAskEmpty: () => void;
  onEmpty: () => void;
  onCancelConfirm: () => void;
}) {
  if (confirm === "empty") {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="text-sm text-text">Empty trash? This cannot be undone.</span>
        <button
          type="button"
          disabled={pending}
          onClick={onEmpty}
          className="h-9 rounded-pill px-3 text-sm font-medium text-danger hover:bg-raised-2 disabled:opacity-60"
        >
          Empty trash
        </button>
        <button type="button" disabled={pending} onClick={onCancelConfirm} className={menuButtonClass(false)}>
          Cancel
        </button>
      </span>
    );
  }

  if (confirm === "delete") {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="text-sm text-text">Delete selected forever? This cannot be undone.</span>
        <button
          type="button"
          disabled={pending}
          onClick={onDeleteSelected}
          className="h-9 rounded-pill px-3 text-sm font-medium text-danger hover:bg-raised-2 disabled:opacity-60"
        >
          Delete forever
        </button>
        <button type="button" disabled={pending} onClick={onCancelConfirm} className={menuButtonClass(false)}>
          Cancel
        </button>
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-pressed={viewingTrash}
        disabled={pending}
        onClick={onShowTrash}
        className={menuButtonClass(viewingTrash)}
      >
        Trash
      </button>
      <button
        type="button"
        aria-pressed={allSelected}
        disabled={pending || visibleCount === 0}
        onClick={onSelectAll}
        className={menuButtonClass(allSelected)}
      >
        Select all
      </button>
      {!viewingTrash && selectedCount > 0 ? (
        <button
          type="button"
          disabled={pending}
          onClick={onTrashSelected}
          className={menuButtonClass(false)}
        >
          Trash selected
        </button>
      ) : null}
      {viewingTrash && selectedCount > 0 ? (
        <button
          type="button"
          disabled={pending}
          onClick={onRestoreSelected}
          className={menuButtonClass(false)}
        >
          Restore selected
        </button>
      ) : null}
      {viewingTrash && selectedCount > 0 ? (
        <button
          type="button"
          disabled={pending}
          onClick={onAskDeleteSelected}
          className="h-9 rounded-pill px-3 text-sm text-danger hover:bg-raised-2 disabled:opacity-60"
        >
          Delete selected
        </button>
      ) : null}
      {viewingTrash && visibleCount > 0 ? (
        <button
          type="button"
          disabled={pending}
          onClick={onAskEmpty}
          className="h-9 rounded-pill px-3 text-sm text-danger hover:bg-raised-2 disabled:opacity-60"
        >
          Empty trash
        </button>
      ) : null}
    </>
  );
}

export function TrashNotice({
  viewingTrash,
  error,
}: {
  viewingTrash: boolean;
  error: string | null;
}) {
  if (!viewingTrash && error == null) return null;
  return (
    <div className="flex flex-col gap-1">
      {viewingTrash ? (
        <p className="text-xs text-text-muted">Trash is deleted after 30 days.</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
