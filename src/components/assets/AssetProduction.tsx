"use client";

import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  keepEpisodeAsset,
  removeEpisodeAsset,
  saveAssetPrompt,
  saveLibraryAsset,
} from "../../app/(studio)/episodes/[episodeId]/assets/library-actions";
import {
  approveAssetStill,
  approveCharacterSheet,
  uploadAssetStill,
  uploadCharacterImage,
} from "../../app/(studio)/episodes/[episodeId]/assets/sheet-actions";
import { trashAssets } from "../../app/(studio)/(chrome)/projects/trash-actions";
import { batchBillLine, batchCountLine, batchImageModel, batchStillTitle } from "../../lib/assets/batch";
import { blankPlaceholder, blankQuestion, plainAssetError } from "../../lib/assets/blanks";
import { shownStoredPrompt } from "../../lib/assets/prompt-stale";
import { laterChangeLine, sheetWardrobe, firstWardrobeScene } from "../../lib/assets/scene-state";
import type { Fact } from "../../lib/domain/fact";
import { canApproveAssetStill, canApproveCharacterSheet, portraitNeedsSheet } from "../../lib/assets/sheet";
import type { ExtractKind } from "../../lib/domain/job";
import { api } from "../../lib/api";
import { expectedGenerationMs } from "../../lib/jobs/progress";
import { GenerationProgress } from "../jobs/GenerationProgress";
import {
  addAssetLabel,
  assetActionDisabledSuffix,
  assetGroups,
  assetTitle,
  assetToolbar,
  buildAssetsConfirm,
  buildAssetsLabel,
  buildPromptLabel,
  buildingAssetsStatus,
  buildingPromptStatus,
  makingPictureStatus,
  cardNextStep,
  pictureVoiceLabel,
  cardActionDisabledSuffix,
  emptyField,
  extractingStatus,
  generateAssetLabel,
  generateSheetConfirm,
  groupCountLabel,
  assetIsReady,
  readyLibraryCount,
  readyTotalText,
  sheetRequiredCopy,
  uploadAssetLabel,
  insideChoice,
  insideOutsideQuestion,
  outsideChoice,
  whichCityQuestion,
  type AssetGroupIcon,
  type LinkedAsset,
  type OpenBlank,
  type PlaceSummary,
  type SceneSide,
  type SiteSummary,
} from "../../lib/assets/production";
import { FavoriteToggle } from "./FavoriteToggle";
import { PrimaryButton } from "../ui/PrimaryButton";
import { StatusChip } from "../ui/StatusChip";
import { SecondaryButton } from "../ui/SecondaryButton";
import { TextField } from "../ui/TextField";

const allKinds = ["character", "scene", "prop"] as const satisfies readonly ExtractKind[];

const groupKind: Record<(typeof assetGroups)[number]["id"], ExtractKind> = {
  characters: "character",
  scenes: "scene",
  props: "prop",
};

export function BatchStillDialog({
  count,
  aspectRatio,
  pending,
  onCancel,
  onConfirm,
}: {
  count: number;
  aspectRatio: "16:9" | "9:16";
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = "batch-stills-title";
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
      onMouseDown={onCancel}
    >
      <div
        role="dialog"
        aria-labelledby={titleId}
        className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card md:w-[520px]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="text-base font-bold text-text">
          {batchStillTitle}
        </h2>
        <p className="text-sm text-text">{batchCountLine(count)}</p>
        <p className="text-sm text-text">{batchImageModel}</p>
        <p className="text-sm text-text">{aspectRatio}</p>
        <p className="text-sm text-text">{batchBillLine}</p>
        <div className="flex justify-end gap-2">
          <SecondaryButton type="button" disabled={pending} onClick={onCancel}>
            Cancel
          </SecondaryButton>
          <PrimaryButton type="button" disabled={pending} onClick={onConfirm}>
            {batchStillTitle}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function shown(value: string | undefined): string {
  if (typeof value !== "string" || value.trim() === "") return emptyField;
  return value;
}

function contradictionText(value: string | undefined): string | null {
  if (typeof value !== "string" || !value.startsWith("This extraction contradicts")) return null;
  return value;
}

function thrownMessage(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") {
      return body.message;
    }
  }
  return null;
}

export function AssetProduction({
  children,
  scriptLocked = false,
  projectId = "",
  episodeId = "",
  assets = [],
  openKinds = [],
  openKindStarted = {},
  openPromptIds = [],
  contradictions = {},
  places = [],
  sites = [],
  openBlanks = [],
  cast = [],
  seasonFacts = [],
}: {
  children?: ReactNode;
  scriptLocked?: boolean;
  projectId?: string;
  episodeId?: string;
  assets?: readonly LinkedAsset[];
  openKinds?: readonly ExtractKind[];
  openKindStarted?: Partial<Record<ExtractKind, string>>;
  openPromptIds?: readonly string[];
  contradictions?: Partial<Record<ExtractKind, string>>;
  places?: readonly PlaceSummary[];
  sites?: readonly SiteSummary[];
  openBlanks?: readonly OpenBlank[];
  aspectRatio?: "16:9" | "9:16";
  cast?: readonly LinkedAsset[];
  seasonFacts?: readonly Fact[];
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [buildingAssets, setBuildingAssets] = useState(false);
  const [buildError, setBuildError] = useState("");
  const [pendingBuild, setPendingBuild] = useState<{ kinds: readonly ExtractKind[]; rebuild: boolean; label: string } | null>(
    null,
  );
  const total = assets.length;
  const ready = readyLibraryCount(assets);

  function askBuild(kinds: readonly ExtractKind[], rebuild: boolean, label: string) {
    if (!scriptLocked || sending.current || buildingAssets || projectId === "" || episodeId === "") return;
    setBuildError("");
    setPendingBuild({ kinds, rebuild, label });
  }

  async function confirmBuild() {
    if (!pendingBuild || sending.current || buildingAssets) return;
    if (!scriptLocked || projectId === "" || episodeId === "") return;
    const request = pendingBuild;
    sending.current = true;
    setBuildingAssets(true);
    setBuildError("");
    setPendingBuild(null);
    try {
      await api<{ ok: true }>(`/api/projects/${projectId}/build-assets`, {
        method: "POST",
        body: JSON.stringify({
          confirm: true,
          episodeId,
          kinds: request.kinds,
          rebuild: request.rebuild,
        }),
      });
      router.refresh();
    } catch (caught) {
      const message = thrownMessage(caught);
      if (message) setBuildError(message);
    } finally {
      sending.current = false;
      setBuildingAssets(false);
    }
  }

  const buildLine = buildingAssets ? buildingAssetsStatus : buildError;
  return (
    <section data-asset-production className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-base font-bold text-text">{assetTitle}</h1>
          <p className="text-sm text-text-muted tabular-nums">{readyTotalText(total, ready)}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {assetToolbar.map((action) => {
              const closed = !scriptLocked || buildingAssets;
              if (closed) {
                return action.accent ? (
                  <PrimaryButton
                    key={action.label}
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="cursor-not-allowed"
                  >
                    {action.label}
                  </PrimaryButton>
                ) : (
                  <DisabledPill
                    key={action.label}
                    label={action.label}
                    suffix={assetActionDisabledSuffix}
                    tone="default"
                  />
                );
              }
              if (action.accent) {
                return (
                  <PrimaryButton
                    key={action.label}
                    type="button"
                    onClick={() => askBuild(allKinds, action.rebuild, action.label)}
                  >
                    {action.label}
                  </PrimaryButton>
                );
              }
              return (
                <SecondaryButton
                  key={action.label}
                  type="button"
                  onClick={() => askBuild(allKinds, action.rebuild, action.label)}
                >
                  {action.label}
                </SecondaryButton>
              );
            })}
          </div>
          {buildingAssets ? (
            <GenerationProgress expectedMs={expectedGenerationMs("rewrite")} label={buildingAssetsStatus} />
          ) : buildLine !== "" ? (
            <p role="status" className="text-sm text-text">
              {buildLine}
            </p>
          ) : null}
          {openKinds.map((kind) => (
            <GenerationProgress
              key={kind}
              startedAt={openKindStarted[kind]}
              expectedMs={expectedGenerationMs("extract")}
              label={extractingStatus(kind)}
            />
          ))}
        </div>
      </div>
      {pendingBuild ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
          onMouseDown={() => {
            if (!buildingAssets) setPendingBuild(null);
          }}
        >
          <div
            role="dialog"
            aria-labelledby="build-assets-title"
            className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card md:w-[520px]"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id="build-assets-title" className="text-base font-bold text-text">
              {pendingBuild.label}
            </h2>
            <p className="text-sm text-text">{buildAssetsConfirm}</p>
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" disabled={buildingAssets} onClick={() => setPendingBuild(null)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton type="button" disabled={buildingAssets} onClick={() => void confirmBuild()}>
                {pendingBuild.label}
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : null}
      {scriptLocked && total > 0 ? (
        <p className="text-sm text-text-muted">
          {openBlanks.length > 0
            ? "Answer the question on each card, then click Build prompt. Picture and voice can stay closed."
            : "Click Build prompt on a card. It writes the picture. Then click Generate."}
        </p>
      ) : null}
      {scriptLocked && cast.length > 0 ? (
        <ProjectCast projectId={projectId} episodeId={episodeId} cast={cast} />
      ) : null}
      {assetGroups.map((group, index) => (
        <AssetGroup
          key={group.id}
          group={group}
          assets={assets}
          note={contradictionText(contradictions[groupKind[group.id]])}
          scriptLocked={scriptLocked}
          projectId={projectId}
          episodeId={episodeId}
          buildingAssets={buildingAssets}
          onBuild={() => askBuild([groupKind[group.id]], false, buildAssetsLabel)}
          openPromptIds={openPromptIds}
          places={places}
          sites={sites}
          openBlanks={openBlanks}
          seasonFacts={seasonFacts}
        >
          {index === 0 ? children : null}
        </AssetGroup>
      ))}
    </section>
  );
}

const emptyLibraryFields = {
  name: "",
  role: "",
  appearance: "",
  styling: "",
  location: "",
  time: "",
  description: "",
  lighting: "",
  type: "",
  rank: "",
};

function ProjectCast({
  projectId,
  episodeId,
  cast,
}: {
  projectId: string;
  episodeId: string;
  cast: readonly LinkedAsset[];
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [error, setError] = useState("");

  async function keep(assetId: string) {
    if (sending.current || projectId === "" || episodeId === "") return;
    sending.current = true;
    setError("");
    try {
      const result = await keepEpisodeAsset({ projectId, episodeId, assetId });
      if (result.error) setError(result.error);
      else router.refresh();
    } finally {
      sending.current = false;
    }
  }

  return (
    <section aria-label="Project cast" className="flex flex-col gap-2">
      <h2 className="text-sm font-bold text-text">Project cast</h2>
      {error !== "" ? (
        <p role="status" className="text-sm text-text">
          {error}
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {cast.map((asset) => (
          <li key={asset.id} className="flex items-center justify-between gap-3 rounded-card border border-border bg-raised px-3 py-2">
            <span className="truncate text-sm text-text">{asset.name}</span>
            <SecondaryButton type="button" size="compact" onClick={() => void keep(asset.id)}>
              Keep
            </SecondaryButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AssetGroup({
  group,
  assets,
  note,
  scriptLocked,
  projectId,
  episodeId,
  buildingAssets,
  onBuild,
  openPromptIds,
  places,
  sites,
  openBlanks,
  seasonFacts,
  children,
}: {
  group: (typeof assetGroups)[number];
  assets: readonly LinkedAsset[];
  note: string | null;
  scriptLocked: boolean;
  projectId: string;
  episodeId: string;
  buildingAssets: boolean;
  onBuild: () => void;
  openPromptIds: readonly string[];
  places: readonly PlaceSummary[];
  sites: readonly SiteSummary[];
  openBlanks: readonly OpenBlank[];
  seasonFacts: readonly Fact[];
  children?: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const kind = groupKind[group.id];
  const linked = assets.filter((asset) => asset.kind === kind);
  return (
    <section aria-labelledby={`asset-group-${group.id}`} className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 id={`asset-group-${group.id}`} className="text-sm font-bold text-text">
          {group.label}
        </h2>
        <p className="text-sm text-text-muted tabular-nums">
          {linked.length === 0 ? groupCountLabel : String(linked.length)}
        </p>
        {scriptLocked ? (
          <SecondaryButton
            type="button"
            size="compact"
            aria-label={`Add ${group.label}`}
            aria-expanded={adding}
            onClick={() => setAdding((open) => !open)}
          >
            {addAssetLabel}
          </SecondaryButton>
        ) : (
          <DisabledPill label={buildAssetsLabel} suffix={assetActionDisabledSuffix} compact />
        )}
        {scriptLocked ? (
          <SecondaryButton
            type="button"
            size="compact"
            disabled={buildingAssets}
            aria-disabled={buildingAssets ? "true" : undefined}
            className={buildingAssets ? "cursor-not-allowed" : undefined}
            aria-label={`Build assets for ${group.label}`}
            onClick={onBuild}
          >
            {buildAssetsLabel}
          </SecondaryButton>
        ) : null}
      </div>
      {note ? <p className="text-sm text-text">{note}</p> : null}
      {children ? <div>{children}</div> : null}
      <div className="grid grid-cols-4 gap-4">
        {adding ? (
          <article className="min-w-0 rounded-card border border-border bg-raised p-3">
            <LibraryAssetForm
              kind={kind}
              projectId={projectId}
              episodeId={episodeId}
              assetId={null}
              initial={emptyLibraryFields}
              onClose={() => setAdding(false)}
              className=""
            />
          </article>
        ) : null}
        {linked.length === 0 ? (
          <EmptyAssetCard id={group.id} label={group.label} icon={group.icon} />
        ) : (
          linked.map((asset) => (
            <AssetCard
              key={asset.id}
              asset={asset}
              label={group.label}
              icon={group.icon}
              scriptLocked={scriptLocked}
              projectId={projectId}
              episodeId={episodeId}
              building={openPromptIds.includes(asset.id)}
              places={places}
              sites={sites}
              openBlanks={openBlanks.filter((blank) => blank.assetId === asset.id)}
              seasonFacts={seasonFacts}
            />
          ))
        )}
      </div>
    </section>
  );
}

function AssetCard({
  asset,
  label,
  icon,
  scriptLocked,
  projectId,
  episodeId,
  building,
  places,
  sites,
  openBlanks,
  seasonFacts,
}: {
  asset: LinkedAsset;
  label: string;
  icon: AssetGroupIcon;
  scriptLocked: boolean;
  projectId: string;
  episodeId: string;
  building: boolean;
  places: readonly PlaceSummary[];
  sites: readonly SiteSummary[];
  openBlanks: readonly OpenBlank[];
  seasonFacts: readonly Fact[];
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const role = asset.kind === "scene" ? "Scene" : shown(asset.kind === "character" ? asset.facts.role : asset.facts.type);
  const first = shown(asset.kind === "character" ? asset.facts.appearance : asset.facts.description);
  const second =
    asset.kind === "prop"
      ? shown(asset.facts.rank) === emptyField
        ? emptyField
        : `Rank ${asset.facts.rank.trim()}`
      : shown(asset.kind === "character" ? asset.facts.styling : asset.facts.lighting);
  const closed = building || pending;
  const line =
    building || writing
      ? buildingPromptStatus
      : asset.pictureBusy
        ? makingPictureStatus
        : error.trim() !== ""
          ? plainAssetError(error)
          : asset.pictureFailure && asset.pictureFailure.trim() !== ""
            ? asset.pictureFailure
            : (asset.promptFailure ?? "");

  async function start() {
    if (!scriptLocked || projectId === "" || episodeId === "" || sending.current || building) return;
    sending.current = true;
    setPending(true);
    setWriting(true);
    setError("");
    try {
      await api<{ jobId: string }>(`/api/projects/${projectId}/still-prompt`, {
        method: "POST",
        body: JSON.stringify({ episodeId, assetId: asset.id }),
      });
      router.refresh();
    } catch (caught) {
      const message = thrownMessage(caught);
      if (message) setError(message);
    } finally {
      sending.current = false;
      setPending(false);
      setWriting(false);
    }
  }

  async function removeFromEpisode() {
    if (!scriptLocked || projectId === "" || episodeId === "" || sending.current || building) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      const result = await removeEpisodeAsset({
        projectId,
        episodeId,
        assetId: asset.id,
      });
      if (result.error) setError(result.error);
      else router.refresh();
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  async function trash() {
    if (!scriptLocked || projectId === "" || sending.current || building) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      const result = await trashAssets(projectId, [asset.id]);
      if (result.error) setError(result.error);
      else router.refresh();
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  const scene = asset.kind === "scene" ? sceneParts(asset) : { location: "", time: "" };

  return (
    <article className="min-w-0 rounded-card border border-border bg-raised p-3">
      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-control bg-raised-2 text-text-faint">
        <div className="absolute top-2 left-2 z-10">
          <StatusChip status={assetIsReady(asset) ? "ready" : "pending"} />
        </div>
        {asset.previewUrl ? (
          <img src={asset.previewUrl} alt={asset.name} className="h-full w-full object-contain" />
        ) : (
          <GroupIcon icon={icon} />
        )}
      </div>
      <p className="mt-3 truncate text-sm font-bold text-text">{asset.name}</p>
      <p className="truncate text-xs text-text-muted">{role}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <FavoriteToggle assetId={asset.id} favorite={asset.favorite === true} />
        {scriptLocked ? (
          <SecondaryButton
            size="compact"
            disabled={closed}
            aria-disabled={closed ? "true" : undefined}
            className={closed ? "cursor-not-allowed" : undefined}
            onClick={() => void start()}
          >
            {buildPromptLabel}
          </SecondaryButton>
        ) : null}
        {scriptLocked ? (
          <SecondaryButton
            type="button"
            size="compact"
            disabled={closed}
            aria-expanded={editing}
            aria-label={`Edit ${asset.name}`}
            onClick={() => setEditing((open) => !open)}
          >
            Edit
          </SecondaryButton>
        ) : null}
        {scriptLocked ? (
          <SecondaryButton
            type="button"
            size="compact"
            disabled={closed}
            aria-label={`Trash ${asset.name}`}
            onClick={() => void trash()}
          >
            Trash
          </SecondaryButton>
        ) : null}
        {scriptLocked ? (
          <SecondaryButton
            type="button"
            size="compact"
            disabled={pending}
            aria-label={`Remove ${asset.name} from episode`}
            onClick={() => void removeFromEpisode()}
          >
            Remove from episode
          </SecondaryButton>
        ) : null}
        {asset.kind === "character" ? (
          <CharacterSheetControls
            asset={asset}
            projectId={projectId}
            episodeId={episodeId}
            closed={closed}
            openBlanks={openBlanks}
          />
        ) : asset.kind === "scene" || asset.kind === "prop" ? (
          <StillControls
            asset={asset}
            projectId={projectId}
            episodeId={episodeId}
            closed={closed}
            openBlanks={openBlanks}
          />
        ) : (
          <>
            <DisabledPill
              label={generateAssetLabel}
              suffix={` for ${label}${cardActionDisabledSuffix}`}
              compact
            />
            <DisabledPill
              label={uploadAssetLabel}
              suffix={` for ${label}${cardActionDisabledSuffix}`}
              compact
            />
          </>
        )}
      </div>
      {building || writing || asset.pictureBusy ? (
        <div className="mt-2">
          <GenerationProgress
            startedAt={writing ? null : asset.activityStartedAt}
            expectedMs={expectedGenerationMs(asset.pictureBusy && !building && !writing ? "still" : "prompt")}
            label={asset.pictureBusy && !building && !writing ? makingPictureStatus : buildingPromptStatus}
          />
        </div>
      ) : line !== "" ? (
        <p role="status" className="mt-2 text-sm text-text">
          {line}
        </p>
      ) : null}
      {editing ? (
        <LibraryAssetForm
          key={[
            asset.id,
            asset.name,
            asset.facts.role,
            asset.facts.appearance,
            asset.facts.styling,
            asset.facts.location,
            asset.facts.time,
            asset.facts.description,
            asset.facts.lighting,
            asset.facts.type,
            asset.facts.rank,
          ].join("|")}
          kind={asset.kind}
          projectId={projectId}
          episodeId={episodeId}
          assetId={asset.id}
          initial={{
            name: asset.kind === "scene" ? "" : asset.name,
            role: asset.facts.role ?? "",
            appearance: asset.facts.appearance ?? "",
            styling: asset.facts.styling ?? "",
            location: scene.location,
            time: scene.time,
            description: asset.facts.description ?? "",
            lighting: asset.facts.lighting ?? "",
            type: asset.facts.type ?? "",
            rank: asset.facts.rank ?? "",
          }}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {scriptLocked ? (
        <p className="mt-3 text-sm text-text">
          {cardNextStep({
            prompt: asset.prompt,
            promptStale: asset.promptStale,
            blankCount: openBlanks.length,
            ready: assetIsReady(asset),
          })}
        </p>
      ) : null}
      <p className="mt-3 text-xs text-text-faint">{first}</p>
      <p className="text-xs text-text-faint">{second}</p>
      {asset.kind === "character" ? <LaterWardrobe name={asset.name} facts={seasonFacts} /> : null}
      {openBlanks.length > 0 ? (
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-sm text-text">The story left this out. One short answer is enough.</p>
          {openBlanks.map((blank) => (
            <OpenBlankForm
              key={blank.id}
              blank={blank}
              projectId={projectId}
              episodeId={episodeId}
            />
          ))}
        </div>
      ) : null}
      {scriptLocked ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-text-muted">
            {asset.kind === "character" ? pictureVoiceLabel : "Picture prompt"}
          </summary>
          <p className="mt-2 text-xs text-text-muted">
            {asset.kind === "character"
              ? "Build prompt writes the picture. Voice notes are optional and only change how they talk."
              : "Build prompt writes the picture. Change the text only if you want different wording."}
          </p>
          <p className="truncate text-xs text-text-faint">
            {shownStoredPrompt(asset.prompt, asset.promptStale === true)}
          </p>
          <PromptEditor
            key={`${asset.id}|${asset.promptStale === true ? "stale" : "current"}|${asset.prompt}`}
            assetId={asset.id}
            assetName={asset.name}
            projectId={projectId}
            episodeId={episodeId}
            initial={asset.promptStale === true ? "" : asset.prompt}
          />
          {asset.kind === "character" ? (
            <CharacterSpeech
              key={`${asset.id}|${asset.speechNote ?? ""}|${asset.speechSample ?? ""}`}
              assetId={asset.id}
              projectId={projectId}
              episodeId={episodeId}
              speechNote={asset.speechNote ?? ""}
              speechSample={asset.speechSample ?? ""}
            />
          ) : null}
        </details>
      ) : (
        <p className="truncate text-xs text-text-faint">
          {shownStoredPrompt(asset.prompt, asset.promptStale === true)}
        </p>
      )}
      <SceneCity asset={asset} places={places} projectId={projectId} episodeId={episodeId} />
      <SceneSite asset={asset} sites={sites} projectId={projectId} episodeId={episodeId} />
    </article>
  );
}

const sceneDot = " \u00B7 ";

function sceneParts(asset: LinkedAsset): { location: string; time: string } {
  const location = asset.facts.location?.trim() ?? "";
  const time = asset.facts.time?.trim() ?? "";
  if (location !== "" || time !== "") return { location, time };
  const splitAt = asset.name.indexOf(sceneDot);
  if (splitAt === -1) return { location: asset.name, time: "" };
  return {
    location: asset.name.slice(0, splitAt),
    time: asset.name.slice(splitAt + sceneDot.length),
  };
}

function PromptEditor({
  assetId,
  assetName,
  projectId,
  episodeId,
  initial,
}: {
  assetId: string;
  assetName: string;
  projectId: string;
  episodeId: string;
  initial: string;
}) {
  const router = useRouter();
  const [prompt, setPrompt] = useState(initial);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const ready = prompt.trim() !== "" && projectId !== "" && episodeId !== "";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || pending) return;
    setError("");
    startTransition(async () => {
      const result = await saveAssetPrompt({
        projectId,
        episodeId,
        assetId,
        prompt,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="mt-3 flex flex-col gap-2">
      <label htmlFor={`prompt-${assetId}`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Picture prompt
        <span className="text-xs font-normal text-text-muted">
          Filled in by Build prompt. Change it only if you want different wording.
        </span>
        <textarea
          id={`prompt-${assetId}`}
          value={prompt}
          maxLength={8000}
          rows={3}
          disabled={pending}
          onChange={(event) => setPrompt(event.target.value)}
          className="w-full rounded-control border border-border bg-raised px-3 py-2 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      </label>
      {error !== "" ? (
        <p role="status" className="text-sm text-text">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <SecondaryButton
          type="submit"
          size="compact"
          disabled={!ready || pending}
          aria-label={`Save prompt for ${assetName}`}
        >
          Save
        </SecondaryButton>
      </div>
    </form>
  );
}

function LibraryAssetForm({
  kind,
  projectId,
  episodeId,
  assetId,
  initial,
  onClose,
  className = "mt-3",
}: {
  kind: ExtractKind;
  projectId: string;
  episodeId: string;
  assetId: string | null;
  initial: typeof emptyLibraryFields;
  onClose: () => void;
  className?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(initial.name);
  const [role, setRole] = useState(initial.role);
  const [appearance, setAppearance] = useState(initial.appearance);
  const [styling, setStyling] = useState(initial.styling);
  const [location, setLocation] = useState(initial.location);
  const [time, setTime] = useState(initial.time);
  const [description, setDescription] = useState(initial.description);
  const [lighting, setLighting] = useState(initial.lighting);
  const [type, setType] = useState(initial.type);
  const [rank, setRank] = useState(initial.rank);
  const fieldId = assetId ?? `new-${kind}`;
  const ready =
    kind === "character"
      ? name.trim() !== "" && role !== "" && appearance.trim() !== "" && styling.trim() !== ""
      : kind === "scene"
        ? location.trim() !== "" && time.trim() !== "" && description.trim() !== "" && lighting.trim() !== ""
        : name.trim() !== "" && type.trim() !== "" && description.trim() !== "" && rank.trim() !== "";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || projectId === "" || episodeId === "" || pending) return;
    setError("");
    const fields =
      kind === "character"
        ? { kind, name, role, appearance, styling }
        : kind === "scene"
          ? { kind, location, time, description, lighting }
          : { kind, name, type, description, rank };
    startTransition(async () => {
      const result = await saveLibraryAsset({
        projectId,
        episodeId,
        assetId,
        fields,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <form data-library-form={kind} onSubmit={save} className={`${className} flex flex-col gap-2`}>
      {kind === "character" ? (
        <>
          <TextField id={`name-${fieldId}`} label="Name" value={name} maxLength={160} onChange={(event) => setName(event.target.value)} />
          <label className="flex flex-col gap-2 text-sm font-medium text-text" htmlFor={`role-${fieldId}`}>
            Role
            <select
              id={`role-${fieldId}`}
              value={role}
              className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text"
              onChange={(event) => setRole(event.target.value)}
            >
              <option value="">Choose a role</option>
              <option value="protagonist">protagonist</option>
              <option value="supporting">supporting</option>
              <option value="extra">extra</option>
            </select>
          </label>
          <TextField
            id={`appearance-${fieldId}`}
            label="Appearance"
            value={appearance}
            maxLength={2000}
            onChange={(event) => setAppearance(event.target.value)}
          />
          <TextField
            id={`styling-${fieldId}`}
            label="Styling"
            value={styling}
            maxLength={2000}
            onChange={(event) => setStyling(event.target.value)}
          />
        </>
      ) : null}
      {kind === "scene" ? (
        <>
          <TextField
            id={`location-${fieldId}`}
            label="Location"
            value={location}
            maxLength={160}
            onChange={(event) => setLocation(event.target.value)}
          />
          <TextField id={`time-${fieldId}`} label="Time" value={time} maxLength={160} onChange={(event) => setTime(event.target.value)} />
          <TextField
            id={`description-${fieldId}`}
            label="Description"
            value={description}
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
          />
          <TextField
            id={`lighting-${fieldId}`}
            label="Lighting"
            value={lighting}
            maxLength={2000}
            onChange={(event) => setLighting(event.target.value)}
          />
        </>
      ) : null}
      {kind === "prop" ? (
        <>
          <TextField id={`name-${fieldId}`} label="Name" value={name} maxLength={160} onChange={(event) => setName(event.target.value)} />
          <TextField id={`type-${fieldId}`} label="Type" value={type} maxLength={160} onChange={(event) => setType(event.target.value)} />
          <TextField
            id={`description-${fieldId}`}
            label="Description"
            value={description}
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
          />
          <TextField id={`rank-${fieldId}`} label="Rank" value={rank} maxLength={40} onChange={(event) => setRank(event.target.value)} />
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <SecondaryButton type="submit" size="compact" disabled={pending || !ready}>
          Save
        </SecondaryButton>
        <SecondaryButton type="button" size="compact" disabled={pending} onClick={onClose}>
          Cancel
        </SecondaryButton>
      </div>
      {error !== "" ? (
        <p role="status" className="text-sm text-text">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function CharacterSpeech({
  assetId,
  projectId,
  episodeId,
  speechNote,
  speechSample,
}: {
  assetId: string;
  projectId: string;
  episodeId: string;
  speechNote: string;
  speechSample: string;
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState(speechNote);
  const [sample, setSample] = useState(speechSample);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (projectId === "" || episodeId === "" || sending.current) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      await api<{ ok: true }>(`/api/projects/${projectId}/speech`, {
        method: "POST",
        body: JSON.stringify({
          episodeId,
          assetId,
          speechNote: note,
          speechSample: sample,
        }),
      });
      router.refresh();
    } catch (caught) {
      const message = thrownMessage(caught);
      if (message) setError(message);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <form data-character-speech onSubmit={(event) => void save(event)} className="mt-3 flex flex-col gap-2">
      <TextField
        id={`speech-note-${assetId}`}
        label="How they talk"
        placeholder="Short sentences, never shouts"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <TextField
        id={`speech-sample-${assetId}`}
        label="A line they would say"
        placeholder="Leave it. I am done."
        value={sample}
        onChange={(event) => setSample(event.target.value)}
      />
      <SecondaryButton type="submit" size="compact" disabled={pending}>
        Save
      </SecondaryButton>
      {error !== "" ? (
        <p role="status" className="text-sm text-text">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function OpenBlankForm({
  blank,
  projectId,
  episodeId,
}: {
  blank: OpenBlank;
  projectId: string;
  episodeId: string;
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [decision, setDecision] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const line = decision.trim();
    if (projectId === "" || episodeId === "" || line === "" || sending.current) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      await api<{ ok: true }>(`/api/projects/${projectId}/blank`, {
        method: "POST",
        body: JSON.stringify({
          episodeId,
          assetId: blank.assetId,
          field: blank.field,
          decision: line,
        }),
      });
      router.refresh();
    } catch (caught) {
      const message = thrownMessage(caught);
      if (message) setError(message);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <form data-open-blank={blank.field} onSubmit={(event) => void save(event)} className="flex flex-col gap-2">
      <TextField
        id={`blank-${blank.id}`}
        label={blankQuestion(blank.field)}
        placeholder={blankPlaceholder(blank.field)}
        value={decision}
        onChange={(event) => setDecision(event.target.value)}
      />
      <SecondaryButton type="submit" size="compact" disabled={pending || decision.trim() === ""}>
        Save
      </SecondaryButton>
      {error !== "" ? (
        <p role="status" className="text-sm text-text">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function SceneCity({
  asset,
  places,
  projectId,
  episodeId,
}: {
  asset: LinkedAsset;
  places: readonly PlaceSummary[];
  projectId: string;
  episodeId: string;
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [error, setError] = useState("");
  if (asset.kind !== "scene") return null;
  const place = places.find((item) => item.id === asset.placeId) ?? null;
  if (!place && places.length === 0) return null;

  async function assign(placeId: string) {
    if (projectId === "" || episodeId === "" || sending.current || placeId === "") return;
    sending.current = true;
    setError("");
    try {
      await api<{ ok: true }>(`/api/projects/${projectId}/place`, {
        method: "POST",
        body: JSON.stringify({
          action: "assign",
          episodeId,
          assetId: asset.id,
          placeId,
        }),
      });
      router.refresh();
    } catch (caught) {
      const message = thrownMessage(caught);
      if (message) setError(message);
    } finally {
      sending.current = false;
    }
  }

  if (!place) {
    return (
      <label className="mt-3 flex flex-col gap-2 text-sm font-medium text-text">
        {whichCityQuestion}
        <select
          name="placeId"
          className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text"
          defaultValue=""
          onChange={(event) => {
            const placeId = event.target.value;
            if (placeId !== "") void assign(placeId);
          }}
        >
          <option value="">Choose a city</option>
          {places.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {error !== "" ? (
          <p role="status" className="font-normal text-text">
            {error}
          </p>
        ) : null}
      </label>
    );
  }

  return (
    <PlaceLinesForm
      key={`${place.id}|${place.light}|${place.ground}|${place.movement}|${place.distinguish}`}
      projectId={projectId}
      episodeId={episodeId}
      assetId={asset.id}
      place={place}
    />
  );
}

function PlaceLinesForm({
  projectId,
  episodeId,
  assetId,
  place,
}: {
  projectId: string;
  episodeId: string;
  assetId: string;
  place: PlaceSummary;
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [light, setLight] = useState(place.light);
  const [ground, setGround] = useState(place.ground);
  const [movement, setMovement] = useState(place.movement);
  const [distinguish, setDistinguish] = useState(place.distinguish);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (projectId === "" || episodeId === "" || sending.current) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      await api<{ ok: true }>(`/api/projects/${projectId}/place`, {
        method: "POST",
        body: JSON.stringify({
          action: "lines",
          episodeId,
          placeId: place.id,
          light,
          ground,
          movement,
          distinguish,
        }),
      });
      router.refresh();
    } catch (caught) {
      const message = thrownMessage(caught);
      if (message) setError(message);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="mt-3 flex flex-col gap-2">
      <TextField id={`light-${assetId}`} label="Light" value={light} onChange={(event) => setLight(event.target.value)} />
      <TextField id={`ground-${assetId}`} label="Ground" value={ground} onChange={(event) => setGround(event.target.value)} />
      <TextField
        id={`movement-${assetId}`}
        label="Movement"
        value={movement}
        onChange={(event) => setMovement(event.target.value)}
      />
      <TextField
        id={`distinguish-${assetId}`}
        label="Distinguish"
        value={distinguish}
        onChange={(event) => setDistinguish(event.target.value)}
      />
      <SecondaryButton type="submit" size="compact" disabled={pending}>
        Save
      </SecondaryButton>
      {error !== "" ? (
        <p role="status" className="text-sm text-text">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function SceneSite({
  asset,
  sites,
  projectId,
  episodeId,
}: {
  asset: LinkedAsset;
  sites: readonly SiteSummary[];
  projectId: string;
  episodeId: string;
}) {
  if (asset.kind !== "scene" || !asset.placeId) return null;
  const choices = sites.filter((item) => item.placeId === asset.placeId);
  if (choices.length === 0) return null;
  const current = choices.find((item) => item.id === asset.siteId) ?? null;
  return (
    <SiteForm
      key={`${asset.siteId ?? ""}|${asset.side ?? ""}|${choices
        .map((item) => `${item.id}|${item.materials}|${item.condition}`)
        .join(";")}`}
      projectId={projectId}
      episodeId={episodeId}
      assetId={asset.id}
      choices={choices}
      siteId={current?.id ?? ""}
      side={asset.side ?? ""}
      materials={current?.materials ?? ""}
      condition={current?.condition ?? ""}
    />
  );
}

function SiteForm({
  projectId,
  episodeId,
  assetId,
  choices,
  siteId,
  side,
  materials,
  condition,
}: {
  projectId: string;
  episodeId: string;
  assetId: string;
  choices: readonly SiteSummary[];
  siteId: string;
  side: SceneSide | "";
  materials: string;
  condition: string;
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [chosenSite, setChosenSite] = useState(siteId);
  const [chosenSide, setChosenSide] = useState<SceneSide | "">(side);
  const [materialsText, setMaterialsText] = useState(materials);
  const [conditionText, setConditionText] = useState(condition);

  function chooseSite(nextId: string) {
    setChosenSite(nextId);
    const next = choices.find((item) => item.id === nextId);
    if (!next) return;
    setMaterialsText(next.materials);
    setConditionText(next.condition);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (projectId === "" || episodeId === "" || sending.current) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      await api<{ ok: true }>(`/api/projects/${projectId}/site`, {
        method: "POST",
        body: JSON.stringify({
          episodeId,
          assetId,
          siteId: chosenSite,
          side: chosenSide,
          materials: materialsText,
          condition: conditionText,
        }),
      });
      router.refresh();
    } catch (caught) {
      const message = thrownMessage(caught);
      if (message) setError(message);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="mt-3 flex flex-col gap-2">
      <label className="flex flex-col gap-2 text-sm font-medium text-text">
        Site
        <select
          name="siteId"
          value={chosenSite}
          className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text"
          onChange={(event) => chooseSite(event.target.value)}
        >
          <option value="">Choose a site</option>
          {choices.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium text-text">
        {insideOutsideQuestion}
        <select
          name="side"
          value={chosenSide}
          className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text"
          onChange={(event) => setChosenSide(event.target.value as SceneSide | "")}
        >
          <option value="">Choose</option>
          <option value="interior">{insideChoice}</option>
          <option value="exterior">{outsideChoice}</option>
        </select>
      </label>
      <TextField
        id={`materials-${assetId}`}
        label="Materials"
        value={materialsText}
        onChange={(event) => setMaterialsText(event.target.value)}
      />
      <TextField
        id={`condition-${assetId}`}
        label="Condition"
        value={conditionText}
        onChange={(event) => setConditionText(event.target.value)}
      />
      <SecondaryButton type="submit" size="compact" disabled={pending}>
        Save
      </SecondaryButton>
      {error !== "" ? (
        <p role="status" className="text-sm text-text">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function LaterWardrobe({ name, facts }: { name: string; facts: readonly Fact[] }) {
  const later = sheetWardrobe(facts, name, firstWardrobeScene(facts, name)).laterChanges;
  if (later.length === 0) return null;
  return (
    <div className="mt-3 flex flex-col gap-1">
      {later.map((fact) => (
        <p key={fact.id} className="text-xs text-text-faint">
          {laterChangeLine(fact)}
        </p>
      ))}
    </div>
  );
}

function CharacterSheetControls({
  asset,
  projectId,
  episodeId,
  closed,
  openBlanks,
}: {
  asset: LinkedAsset;
  projectId: string;
  episodeId: string;
  closed: boolean;
  openBlanks: readonly OpenBlank[];
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const files = asset.files ?? [];
  const canGenerate = asset.prompt.trim() !== "" && asset.promptStale !== true && openBlanks.length === 0;
  const approved = typeof asset.sheetApprovedAt === "string" && asset.sheetApprovedAt !== "";
  const titleId = `generate-${asset.id}`;

  async function confirmGenerate() {
    if (!canGenerate || sending.current || projectId === "") return;
    sending.current = true;
    setConfirming(false);
    setMessage(makingPictureStatus);
    try {
      await api<{ jobId: string }>(`/api/assets/${asset.id}/generate`, {
        method: "POST",
        body: JSON.stringify({ confirm: true }),
      });
      setMessage("");
      router.refresh();
    } catch (caught) {
      const text = thrownMessage(caught);
      if (text) setMessage(text);
    } finally {
      sending.current = false;
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setMessage("");
    try {
      const data = new FormData(event.currentTarget);
      data.set("assetId", asset.id);
      data.set("projectId", projectId);
      data.set("episodeId", episodeId);
      const result = await uploadCharacterImage(data);
      if (result.error) setMessage(result.error);
      else {
        setUploading(false);
        router.refresh();
      }
    } finally {
      sending.current = false;
    }
  }

  async function approve() {
    if (sending.current || !canApproveCharacterSheet(files)) return;
    sending.current = true;
    setMessage("");
    try {
      const result = await approveCharacterSheet({ projectId, episodeId, assetId: asset.id });
      if (result.error) setMessage(result.error);
      else router.refresh();
    } finally {
      sending.current = false;
    }
  }

  return (
    <>
      {canGenerate ? (
        <SecondaryButton type="button" size="compact" disabled={closed} onClick={() => setConfirming(true)}>
          {generateAssetLabel}
        </SecondaryButton>
      ) : (
        <DisabledPill label={generateAssetLabel} suffix={` for ${asset.name}${cardActionDisabledSuffix}`} compact />
      )}
      <SecondaryButton type="button" size="compact" disabled={closed} onClick={() => setUploading((open) => !open)}>
        {uploadAssetLabel}
      </SecondaryButton>
      {portraitNeedsSheet(files) ? <p className="basis-full text-xs text-text">{sheetRequiredCopy}</p> : null}
      {!approved && canApproveCharacterSheet(files) ? (
        <SecondaryButton type="button" size="compact" disabled={closed} aria-label={`Approve ${asset.name}`} onClick={() => void approve()}>
          Approve
        </SecondaryButton>
      ) : null}
      {message === makingPictureStatus ? (
        <div className="basis-full">
          <GenerationProgress expectedMs={expectedGenerationMs("still")} label={makingPictureStatus} />
        </div>
      ) : message !== "" ? (
        <p role="status" className="basis-full text-sm text-text">
          {plainAssetError(message)}
        </p>
      ) : null}
      {uploading ? (
        <form className="basis-full flex flex-col gap-2" onSubmit={(event) => void upload(event)}>
          <label className="flex flex-col gap-2 text-sm font-medium text-text">
            Sheet or Portrait
            <select name="choice" defaultValue="sheet" className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text">
              <option value="sheet">Sheet</option>
              <option value="portrait">Portrait</option>
            </select>
          </label>
          <input name="file" type="file" accept="image/jpeg,image/png,image/webp" required className="text-sm text-text" />
          <SecondaryButton type="submit" size="compact">
            {uploadAssetLabel}
          </SecondaryButton>
        </form>
      ) : null}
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
    </>
  );
}

function StillControls({
  asset,
  projectId,
  episodeId,
  closed,
  openBlanks,
}: {
  asset: LinkedAsset;
  projectId: string;
  episodeId: string;
  closed: boolean;
  openBlanks: readonly OpenBlank[];
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const files = asset.files ?? [];
  const canGenerate = asset.prompt.trim() !== "" && asset.promptStale !== true && openBlanks.length === 0;
  const titleId = `generate-${asset.id}`;

  async function confirmGenerate() {
    if (!canGenerate || sending.current || projectId === "") return;
    sending.current = true;
    setConfirming(false);
    setMessage(makingPictureStatus);
    const body =
      asset.kind === "scene"
        ? { confirm: true, sceneNumber: asset.sceneNumber }
        : { confirm: true };
    try {
      await api<{ jobId: string }>(`/api/assets/${asset.id}/generate`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMessage("");
      router.refresh();
    } catch (caught) {
      const text = thrownMessage(caught);
      if (text) setMessage(text);
    } finally {
      sending.current = false;
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setMessage("");
    try {
      const data = new FormData(event.currentTarget);
      data.set("assetId", asset.id);
      data.set("projectId", projectId);
      data.set("episodeId", episodeId);
      const result = await uploadAssetStill(data);
      if (result.error) setMessage(result.error);
      else {
        setUploading(false);
        router.refresh();
      }
    } finally {
      sending.current = false;
    }
  }

  async function approve() {
    if (sending.current || !canApproveAssetStill(files)) return;
    sending.current = true;
    setMessage("");
    try {
      const result = await approveAssetStill({ projectId, episodeId, assetId: asset.id });
      if (result.error) setMessage(result.error);
      else router.refresh();
    } finally {
      sending.current = false;
    }
  }

  return (
    <>
      {canGenerate ? (
        <SecondaryButton type="button" size="compact" disabled={closed} onClick={() => setConfirming(true)}>
          {generateAssetLabel}
        </SecondaryButton>
      ) : (
        <DisabledPill label={generateAssetLabel} suffix={` for ${asset.name}${cardActionDisabledSuffix}`} compact />
      )}
      <SecondaryButton type="button" size="compact" disabled={closed} onClick={() => setUploading((open) => !open)}>
        {uploadAssetLabel}
      </SecondaryButton>
      {canApproveAssetStill(files) ? (
        <SecondaryButton type="button" size="compact" disabled={closed} aria-label={`Approve ${asset.name}`} onClick={() => void approve()}>
          Approve
        </SecondaryButton>
      ) : null}
      {message === makingPictureStatus ? (
        <div className="basis-full">
          <GenerationProgress expectedMs={expectedGenerationMs("still")} label={makingPictureStatus} />
        </div>
      ) : message !== "" ? (
        <p role="status" className="basis-full text-sm text-text">
          {plainAssetError(message)}
        </p>
      ) : null}
      {uploading ? (
        <form className="basis-full flex flex-col gap-2" onSubmit={(event) => void upload(event)}>
          <input name="file" type="file" accept="image/jpeg,image/png,image/webp" required className="text-sm text-text" />
          <SecondaryButton type="submit" size="compact">
            {uploadAssetLabel}
          </SecondaryButton>
        </form>
      ) : null}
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
    </>
  );
}

function EmptyAssetCard({
  id,
  label,
  icon,
}: {
  id: string;
  label: string;
  icon: AssetGroupIcon;
}) {
  return (
    <article
      data-empty-card={id}
      className="min-w-0 rounded-card border border-dashed border-border-strong bg-raised p-3"
    >
      <div className="flex aspect-video items-center justify-center rounded-control bg-raised-2 text-text-faint">
        <GroupIcon icon={icon} />
      </div>
      <p className="mt-3 truncate text-sm font-bold text-text">{emptyField}</p>
      <p className="truncate text-xs text-text-muted">{emptyField}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <DisabledPill
          label={generateAssetLabel}
          suffix={` for ${label}${cardActionDisabledSuffix}`}
          compact
        />
        <DisabledPill
          label={uploadAssetLabel}
          suffix={` for ${label}${cardActionDisabledSuffix}`}
          compact
        />
      </div>
      <p className="mt-3 text-xs text-text-faint">{emptyField}</p>
      <p className="text-xs text-text-faint">{emptyField}</p>
    </article>
  );
}

function DisabledPill({
  label,
  suffix,
  tone = "default",
  compact = false,
}: {
  label: string;
  suffix: string;
  tone?: "default" | "accent";
  compact?: boolean;
}) {
  return (
    <SecondaryButton
      disabled
      aria-disabled="true"
      tone={tone}
      size={compact ? "compact" : "default"}
      className="cursor-not-allowed"
    >
      {label}
      <span className="sr-only">{suffix}</span>
    </SecondaryButton>
  );
}

function GroupIcon({ icon }: { icon: AssetGroupIcon }) {
  if (icon === "person") return <PersonIcon />;
  if (icon === "pin") return <PinIcon />;
  return <CubeIcon />;
}

function PersonIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M5.5 19c.8-3.2 3.2-4.8 6.5-4.8s5.7 1.6 6.5 4.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="11" r="2" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function CubeIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3.5 20 8v8l-8 4.5L4 16V8l8-4.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M12 12.5 20 8M12 12.5 4 8M12 12.5V20.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
