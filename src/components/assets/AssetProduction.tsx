"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ExtractKind } from "../../lib/domain/job";
import { api } from "../../lib/api";
import {
  addAssetDisabledSuffix,
  addAssetLabel,
  assetActionDisabledSuffix,
  assetGroups,
  assetTitle,
  assetToolbar,
  buildPromptLabel,
  buildingPromptStatus,
  cardActionDisabledSuffix,
  emptyField,
  extractingStatus,
  generateAssetLabel,
  groupCountLabel,
  readyTotalText,
  uploadAssetLabel,
  type AssetGroupIcon,
  type LinkedAsset,
} from "../../lib/assets/production";
import { StatusChip } from "../ui/StatusChip";
import { SecondaryButton } from "../ui/SecondaryButton";

const reextractKind: Record<string, ExtractKind> = {
  "Re-extract characters": "character",
  "Re-extract scenes": "scene",
  "Re-extract props": "prop",
};

const groupKind: Record<(typeof assetGroups)[number]["id"], ExtractKind> = {
  characters: "character",
  scenes: "scene",
  props: "prop",
};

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
  openPromptIds = [],
  contradictions = {},
}: {
  children?: ReactNode;
  scriptLocked?: boolean;
  projectId?: string;
  episodeId?: string;
  assets?: readonly LinkedAsset[];
  openKinds?: readonly ExtractKind[];
  openPromptIds?: readonly string[];
  contradictions?: Partial<Record<ExtractKind, string>>;
}) {
  const total = assets.length;
  return (
    <section data-asset-production className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-base font-bold text-text">{assetTitle}</h1>
          <p className="text-sm text-text-muted tabular-nums">{readyTotalText(total)}</p>
        </div>
        {scriptLocked ? (
          <ExtractToolbar
            projectId={projectId}
            episodeId={episodeId}
            openKinds={openKinds}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {assetToolbar.map((action) => (
              <DisabledPill
                key={action.label}
                label={action.label}
                suffix={assetActionDisabledSuffix}
                tone={action.accent ? "accent" : "default"}
              />
            ))}
          </div>
        )}
      </div>
      {assetGroups.map((group, index) => {
        const kind = groupKind[group.id];
        const linked = assets.filter((asset) => asset.kind === kind);
        const note = contradictionText(contradictions[kind]);
        return (
          <section key={group.id} aria-labelledby={`asset-group-${group.id}`} className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <h2 id={`asset-group-${group.id}`} className="text-sm font-bold text-text">
                {group.label}
              </h2>
              <p className="text-sm text-text-muted tabular-nums">
                {linked.length === 0 ? groupCountLabel : String(linked.length)}
              </p>
              <DisabledPill
                label={addAssetLabel}
                suffix={` for ${group.label}${addAssetDisabledSuffix}`}
                compact
              />
            </div>
            {note ? <p className="text-sm text-text">{note}</p> : null}
            {index === 0 && children ? <div>{children}</div> : null}
            <div className="grid grid-cols-4 gap-4">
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
                  />
                ))
              )}
            </div>
          </section>
        );
      })}
    </section>
  );
}

function ExtractToolbar({
  projectId,
  episodeId,
  openKinds,
}: {
  projectId: string;
  episodeId: string;
  openKinds: readonly ExtractKind[];
}) {
  const router = useRouter();
  const sending = useRef<Record<ExtractKind, boolean>>({
    character: false,
    scene: false,
    prop: false,
  });
  const [errors, setErrors] = useState<Partial<Record<ExtractKind, string>>>({});

  async function start(kind: ExtractKind) {
    if (projectId === "" || episodeId === "" || sending.current[kind]) return;
    if (openKinds.includes(kind)) return;
    sending.current[kind] = true;
    setErrors((current) => ({ ...current, [kind]: "" }));
    try {
      await api<{ jobId: string }>(`/api/projects/${projectId}/extract`, {
        method: "POST",
        body: JSON.stringify({ episodeId, kind }),
      });
      router.refresh();
    } catch (error) {
      const message = thrownMessage(error);
      if (message) setErrors((current) => ({ ...current, [kind]: message }));
    } finally {
      sending.current[kind] = false;
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {assetToolbar.map((action) => {
          const kind = reextractKind[action.label];
          if (!kind) {
            return (
              <DisabledPill
                key={action.label}
                label={action.label}
                suffix={assetActionDisabledSuffix}
                tone={action.accent ? "accent" : "default"}
              />
            );
          }
          const open = openKinds.includes(kind);
          return (
            <SecondaryButton
              key={action.label}
              disabled={open}
              aria-disabled={open ? "true" : undefined}
              className={open ? "cursor-not-allowed" : undefined}
              onClick={() => void start(kind)}
            >
              {action.label}
            </SecondaryButton>
          );
        })}
      </div>
      {(["character", "scene", "prop"] as const).map((kind) => {
        const open = openKinds.includes(kind);
        const error = errors[kind];
        const line = open ? extractingStatus(kind) : error && error.trim() !== "" ? error : "";
        if (line === "") return null;
        return (
          <p key={kind} role="status" className="text-sm text-text">
            {line}
          </p>
        );
      })}
    </div>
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
}: {
  asset: LinkedAsset;
  label: string;
  icon: AssetGroupIcon;
  scriptLocked: boolean;
  projectId: string;
  episodeId: string;
  building: boolean;
}) {
  const router = useRouter();
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const role = asset.kind === "scene" ? "Scene" : shown(asset.kind === "character" ? asset.facts.role : asset.facts.type);
  const first = shown(asset.kind === "character" ? asset.facts.appearance : asset.facts.description);
  const second =
    asset.kind === "prop"
      ? shown(asset.facts.rank) === emptyField
        ? emptyField
        : `Rank ${asset.facts.rank.trim()}`
      : shown(asset.kind === "character" ? asset.facts.styling : asset.facts.lighting);
  const closed = building || pending;
  const line = building ? buildingPromptStatus : error.trim() !== "" ? error : "";

  async function start() {
    if (!scriptLocked || projectId === "" || episodeId === "" || sending.current || building) return;
    sending.current = true;
    setPending(true);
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
    }
  }

  return (
    <article className="min-w-0 rounded-card border border-border bg-raised p-3">
      <div className="relative flex aspect-video items-center justify-center rounded-control bg-raised-2 text-text-faint">
        <div className="absolute top-2 left-2">
          <StatusChip status="pending" />
        </div>
        <GroupIcon icon={icon} />
      </div>
      <p className="mt-3 truncate text-sm font-bold text-text">{asset.name}</p>
      <p className="truncate text-xs text-text-muted">{role}</p>
      <div className="mt-3 flex flex-wrap gap-2">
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
      {line !== "" ? (
        <p role="status" className="mt-2 text-sm text-text">
          {line}
        </p>
      ) : null}
      <p className="mt-3 text-xs text-text-faint">{first}</p>
      <p className="text-xs text-text-faint">{second}</p>
      <p className="truncate text-xs text-text-faint">{shown(asset.prompt)}</p>
    </article>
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
