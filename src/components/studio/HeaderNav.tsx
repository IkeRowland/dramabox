"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

function ProjectsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="8" y="1.5" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="1.5" y="8" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="8" y="8" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2 4h10M2 10h10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="5" cy="4" r="1.4" fill="currentColor" />
      <circle cx="9" cy="10" r="1.4" fill="currentColor" />
    </svg>
  );
}

export function NavLinks({
  projectsActive,
  settingsActive,
}: {
  projectsActive: boolean;
  settingsActive: boolean;
}) {
  const item =
    "inline-flex h-8 items-center gap-1.5 rounded-pill px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

  return (
    <nav aria-label="Studio" className="inline-flex items-center rounded-pill bg-raised-3 p-1">
      <Link
        href="/projects"
        aria-current={projectsActive ? "page" : undefined}
        className={`${item} ${projectsActive ? "bg-raised text-text" : "text-text-muted"}`}
      >
        <ProjectsIcon />
        Projects
      </Link>
      <Link
        href="/settings"
        aria-current={settingsActive ? "page" : undefined}
        className={`${item} ${settingsActive ? "bg-raised text-text" : "text-text-muted"}`}
      >
        <SettingsIcon />
        Settings
      </Link>
    </nav>
  );
}

export function HeaderNav() {
  const pathname = usePathname();
  const projectsActive = pathname === "/projects" || pathname.startsWith("/projects/");
  const settingsActive = pathname === "/settings" || pathname.startsWith("/settings/");
  return <NavLinks projectsActive={projectsActive} settingsActive={settingsActive} />;
}
