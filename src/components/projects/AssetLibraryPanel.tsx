"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  deleteTrashedAssets,
  emptyAssetTrash,
  restoreAssets,
  trashAssets,
} from "../../app/(studio)/(chrome)/projects/trash-actions";
import { api } from "../../lib/api";
import { expectedGenerationMs } from "../../lib/jobs/progress";
import { generateAssetLabel, generateSheetConfirm, makingPictureStatus } from "../../lib/assets/production";
import { trashDeleteLabel } from "../../lib/projects/trash";
import { FavoriteToggle } from "../assets/FavoriteToggle";
import { GenerationProgress } from "../jobs/GenerationProgress";
import { JobRefresh } from "../studio/JobRefresh";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { TrashMenus, TrashNotice, useCollectionTrash } from "./TrashMenus";

export type LibraryAsset = {
  id: string;
  name: string;
  kind: "character" | "scene" | "prop";
  trashedAt: string | null;
  prompt?: string;
  promptStale?: boolean;
  favorite?: boolean;
  sceneNumber?: string | null;
  pictureStartedAt?: string | null;
};

const kindLabels: Record<LibraryAsset["kind"], string> = {
  character: "Character",
  scene: "Scene",
  prop: "Prop",
};

export function AssetLibraryPanel({
  projectId,
  assets,
  scriptHref,
}: {
  projectId: string;
  assets: LibraryAsset[];
  scriptHref: string | null;
}) {
  const [viewingTrash, setViewingTrash] = useState(false);
  const visible = assets.filter((asset) => (asset.trashedAt != null) === viewingTrash);
  const trash = useCollectionTrash(visible.map((asset) => asset.id));
  const showHint = !viewingTrash && assets.every((asset) => asset.trashedAt != null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Asset actions" className="flex flex-wrap items-center gap-1">
          <TrashMenus
            viewingTrash={viewingTrash}
            visibleCount={visible.length}
            selectedCount={trash.selectedCount}
            allSelected={trash.allSelected}
            pending={trash.pending}
            confirm={trash.confirm}
            onShowTrash={() => setViewingTrash(true)}
            onSelectAll={trash.selectAll}
            onTrashSelected={() => trash.run(() => trashAssets(projectId, trash.selectedIds))}
            onRestoreSelected={() => trash.run(() => restoreAssets(projectId, trash.selectedIds))}
            onAskDeleteSelected={() => trash.setConfirm("delete")}
            onDeleteSelected={() => trash.run(() => deleteTrashedAssets(projectId, trash.selectedIds))}
            onAskEmpty={() => trash.setConfirm("empty")}
            onEmpty={() => trash.run(() => emptyAssetTrash(projectId))}
            onCancelConfirm={() => trash.setConfirm(null)}
          />
        </div>
        <TrashNotice viewingTrash={viewingTrash} error={trash.error} />
      </div>
      {viewingTrash && visible.length === 0 ? (
        <p className="text-sm text-text-muted">Trash is empty.</p>
      ) : null}
      {showHint ? (
        <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border-strong px-6 py-16 text-center">
          <p className="text-sm text-text-muted">Extraction comes after a locked script.</p>
          {scriptHref ? (
            <Link
              href={scriptHref}
              className="text-sm font-medium text-accent underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              AI rewrite
            </Link>
          ) : null}
        </div>
      ) : null}
      {visible.length > 0 ? (
        <ul
          aria-label="Asset library"
          className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4"
        >
          {visible.map((asset) => (
            <li key={asset.id}>
              <AssetCard
                asset={asset}
                selected={trash.selected.has(asset.id)}
                pending={trash.pending}
                onSelectedChange={(checked) => trash.toggle(asset.id, checked)}
                onRestore={() => trash.run(() => restoreAssets(projectId, [asset.id]))}
                onDelete={() => trash.run(() => deleteTrashedAssets(projectId, [asset.id]))}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function AssetPurgeConfirm({
  pending,
  onDelete,
  onCancel,
}: {
  pending: boolean;
  onDelete: () => void;
  onCancel: () => void;
}) {
  return (
    <>
      <p className="text-xs text-text">This removes the asset.</p>
      <SecondaryButton
        type="button"
        size="compact"
        className="text-danger"
        disabled={pending}
        onClick={onDelete}
      >
        Delete forever
      </SecondaryButton>
      <SecondaryButton type="button" size="compact" disabled={pending} onClick={onCancel}>
        Cancel
      </SecondaryButton>
    </>
  );
}

function AssetCard({
  asset,
  selected,
  pending,
  onSelectedChange,
  onRestore,
  onDelete,
}: {
  asset: LibraryAsset;
  selected: boolean;
  pending: boolean;
  onSelectedChange: (checked: boolean) => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [armed, setArmed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [making, setMaking] = useState(false);
  const trashed = asset.trashedAt != null;
  const canGenerate = asset.kind !== "character" && (asset.prompt ?? "").trim() !== "" && asset.promptStale !== true;
  const titleId = `library-generate-${asset.id}`;

  async function confirmGenerate() {
    if (!canGenerate || sending.current) return;
    sending.current = true;
    setMaking(true);
    try {
      if (asset.kind === "scene" && asset.sceneNumber) {
        await api<{ jobId: string }>(`/api/assets/${asset.id}/generate`, {
          method: "POST",
          body: JSON.stringify({ confirm: true, sceneNumber: asset.sceneNumber }),
        });
      } else {
        await api<{ jobId: string }>(`/api/assets/${asset.id}/generate`, {
          method: "POST",
          body: JSON.stringify({ confirm: true }),
        });
      }
      setConfirming(false);
      router.refresh();
    } catch {
      setMaking(false);
    } finally {
      sending.current = false;
    }
  }

  return (
    <article className="relative flex flex-col gap-3 rounded-card border border-border bg-raised p-4 shadow-card">
      <div className="flex items-start gap-3 pr-8">
        <h2 className="min-w-0 flex-1 truncate text-sm font-bold tracking-[-0.02em] text-text">
          {asset.name}
        </h2>
      </div>
      <label className="absolute top-4 right-4 flex size-5 items-center justify-center">
        <span className="sr-only">Select {asset.name}</span>
        <input
          type="checkbox"
          checked={selected}
          disabled={pending}
          onChange={(event) => onSelectedChange(event.target.checked)}
          className="size-4"
        />
      </label>
      <p className="text-xs text-text-muted">{kindLabels[asset.kind]}</p>
      <FavoriteToggle assetId={asset.id} favorite={asset.favorite === true} />
      {making || asset.pictureStartedAt ? (
        <>
          <GenerationProgress
            startedAt={asset.pictureStartedAt}
            expectedMs={expectedGenerationMs(asset.kind === "character" ? "sheet" : "still")}
            label={makingPictureStatus}
          />
          <JobRefresh />
        </>
      ) : null}
      {trashed ? (
        <>
          <p className="text-xs text-text-muted">{trashDeleteLabel(asset.trashedAt ?? "")}</p>
          <div className="flex flex-wrap gap-2">
            <SecondaryButton type="button" size="compact" disabled={pending} onClick={onRestore}>
              Restore
            </SecondaryButton>
            {armed ? (
              <AssetPurgeConfirm
                pending={pending}
                onDelete={onDelete}
                onCancel={() => setArmed(false)}
              />
            ) : (
              <SecondaryButton
                type="button"
                size="compact"
                className="text-danger"
                disabled={pending}
                onClick={() => setArmed(true)}
              >
                Delete
              </SecondaryButton>
            )}
          </div>
        </>
      ) : (
        <SecondaryButton
          type="button"
          size="compact"
          disabled={!canGenerate || pending}
          aria-disabled={!canGenerate || pending ? "true" : undefined}
          aria-label={`${generateAssetLabel} ${asset.name}`}
          onClick={() => {
            if (canGenerate) setConfirming(true);
          }}
        >
          {generateAssetLabel}
        </SecondaryButton>
      )}
      {confirming ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md" onMouseDown={() => setConfirming(false)}>
          <div
            role="dialog"
            aria-labelledby={titleId}
            className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className="text-base font-bold text-text">
              {generateAssetLabel}
            </h2>
            <p className="text-sm text-text">{generateSheetConfirm}</p>
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setConfirming(false)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton type="button" onClick={() => void confirmGenerate()}>
                {generateAssetLabel}
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}
