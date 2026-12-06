"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import type { Episode } from "../../lib/domain/episode";
import {
  progressSegments,
  railGroups,
  railRows,
  readRailCollapsed,
  stageLine,
  writeRailCollapsed,
  type FrameStagePath,
  type RailMarker,
  type RailStageId,
} from "../../lib/studio/frame";
import { ReloadEpisodeButton } from "./ReloadEpisodeButton";
import {
  AssetIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExportIcon,
  RewriteIcon,
  VideoIcon,
} from "./icons";

const railEvent = "dramabox-rail";

function subscribe(onStoreChange: () => void) {
  window.addEventListener(railEvent, onStoreChange);
  return () => window.removeEventListener(railEvent, onStoreChange);
}

function collapsedSnapshot() {
  return readRailCollapsed(window.sessionStorage);
}

function collapsedOnServer() {
  return false;
}

function StageGlyph({ id }: { id: RailStageId }) {
  if (id === "script") return <RewriteIcon />;
  if (id === "assets") return <AssetIcon />;
  if (id === "shots") return <VideoIcon />;
  return <ExportIcon />;
}

function Marker({ marker, id }: { marker: RailMarker; id: RailStageId }) {
  if (marker === "complete") {
    return (
      <span className="text-success">
        <CheckIcon />
        <span className="sr-only">Completed</span>
      </span>
    );
  }
  if (marker === "current") {
    return (
      <span className="flex size-4 items-center justify-center">
        <span className="size-2 rounded-full bg-accent" />
        <span className="sr-only">Current</span>
      </span>
    );
  }
  return (
    <span className="text-current">
      <StageGlyph id={id} />
      {marker === "blocked" ? <span className="sr-only">Blocked</span> : null}
    </span>
  );
}

export function StudioRail({
  episodeId,
  stagePath,
  rawText,
  scriptLockedAt,
  status,
  hasCharacter = false,
  hasScene = false,
}: {
  episodeId: string;
  stagePath: FrameStagePath;
  rawText: string;
  scriptLockedAt: string | null;
  status: Episode["status"];
  hasCharacter?: boolean;
  hasScene?: boolean;
}) {
  const collapsed = useSyncExternalStore(subscribe, collapsedSnapshot, collapsedOnServer);
  const episode = { rawText, scriptLockedAt, status, hasCharacter, hasScene };
  const groups = railGroups(railRows(episodeId, stagePath, episode));
  const segments = progressSegments(stagePath, episode);

  function toggle() {
    writeRailCollapsed(window.sessionStorage, !collapsed);
    window.dispatchEvent(new Event(railEvent));
  }

  return (
    <div
      data-collapsed={collapsed ? "true" : "false"}
      className={`flex h-full shrink-0 flex-col border-r border-border bg-raised ${collapsed ? "w-[56px]" : "w-[240px]"}`}
    >
      <nav aria-label="Studio stages" className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
        {groups.map((group) => (
          <div key={group.label} className="mb-3 last:mb-0">
            <p
              className={`px-2 pb-1 text-[11px] font-medium tracking-[0.16em] text-text-faint uppercase ${collapsed ? "sr-only" : ""}`}
            >
              {group.label}
            </p>
            <ol className="flex flex-col gap-0.5">
              {group.rows.map((row) => (
                <li key={row.id}>
                  <Link
                    href={row.href}
                    aria-current={row.open ? "page" : undefined}
                    data-marker={row.marker}
                    title={row.label}
                    className={`flex h-9 items-center gap-2 rounded-control text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${collapsed ? "justify-center px-0" : "px-2"} ${row.open ? "bg-raised-3" : "hover:bg-raised-2"} ${row.marker === "blocked" ? "text-text-faint" : "text-text"}`}
                  >
                    <Marker marker={row.marker} id={row.id} />
                    <span className={collapsed ? "sr-only" : "truncate"}>{row.label}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </nav>
      <div className={`flex shrink-0 flex-col gap-3 px-3 pt-1 pb-3 ${collapsed ? "items-center px-2" : ""}`}>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={toggle}
          className={`inline-flex h-9 items-center gap-2 rounded-control text-sm text-text-muted hover:bg-raised-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${collapsed ? "w-9 justify-center" : "px-2"}`}
        >
          {collapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}
          {collapsed ? null : "Collapse sidebar"}
        </button>
        <p className={collapsed ? "sr-only" : "px-2 text-xs text-text-muted"}>{stageLine(stagePath)}</p>
        <div
          role="list"
          aria-label="Stage progress"
          className={`flex gap-1 ${collapsed ? "w-8 flex-col" : "w-full"}`}
        >
          {segments.map((segment) => (
            <div
              key={segment.id}
              role="listitem"
              title={segment.label}
              aria-current={segment.state === "current" ? "step" : undefined}
              aria-label={
                segment.state === "filled"
                  ? `${segment.label} completed`
                  : segment.state === "current"
                    ? `${segment.label} current`
                    : segment.label
              }
              className={`rounded-pill ${collapsed ? "h-1.5 w-full" : "h-1.5 flex-1"} ${segment.state === "current" ? "bg-accent" : segment.state === "filled" ? "bg-accent/45" : "bg-raised-3"}`}
            />
          ))}
        </div>
        {collapsed ? (
          <ReloadEpisodeButton variant="icon" label="Refresh data" />
        ) : (
          <ReloadEpisodeButton variant="footer" />
        )}
      </div>
    </div>
  );
}
