import type { ReactNode } from "react";
import Link from "next/link";
import { EpisodesIcon, LibraryIcon } from "./icons";

export function ProjectSectionTabs({
  projectId,
  showLibrary,
  episodeCount,
  libraryCount,
}: {
  projectId: string;
  showLibrary: boolean;
  episodeCount: number;
  libraryCount: number;
}) {
  return (
    <nav aria-label="Project sections" className="flex gap-6">
      <TabLink
        href={`/projects/${projectId}`}
        active={!showLibrary}
        icon={<EpisodesIcon />}
        label="Episodes"
        count={episodeCount}
      />
      <TabLink
        href={`/projects/${projectId}?tab=library`}
        active={showLibrary}
        icon={<LibraryIcon />}
        label="Asset library"
        count={libraryCount}
      />
    </nav>
  );
}

function TabLink({
  href,
  active,
  icon,
  label,
  count,
}: {
  href: string;
  active: boolean;
  icon: ReactNode;
  label: string;
  count: number;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex items-center gap-2 border-b-2 pb-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        active ? "border-accent text-accent" : "border-transparent text-text-muted"
      }`}
    >
      {icon}
      {label}
      <span className={`rounded-pill px-1.5 text-xs ${active ? "bg-accent/15" : "bg-raised-3"}`}>
        {count}
      </span>
    </Link>
  );
}
