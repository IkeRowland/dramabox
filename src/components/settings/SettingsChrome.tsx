"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  isSettingsSectionId,
  settingsGroupLabel,
  settingsSections,
  type SettingsSectionId,
} from "../../lib/settings/chrome";

const openRowClass =
  "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent";

function MembersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="6" cy="5.25" r="1.9" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11" cy="6" r="1.45" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M2.6 12.4c.45-2.05 1.95-3.05 3.4-3.05s2.95 1 3.4 3.05"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M10.1 9.5c1.05.2 1.9.95 2.3 2.9"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GeneralIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M8 1.75v1.7M8 12.55v1.7M1.75 8h1.7M12.55 8h1.7M3.4 3.4l1.2 1.2M11.4 11.4l1.2 1.2M12.6 3.4l-1.2 1.2M4.6 11.4l-1.2 1.2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function StylesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.25 9.4 6.1 13.4 6.3 10.3 8.7 11.3 12.6 8 10.6 4.7 12.6 5.7 8.7 2.6 6.3 6.6 6.1 8 2.25Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BannedIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.25" stroke="currentColor" strokeWidth="1.4" />
      <path d="M4.3 4.3 11.7 11.7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function PromptPacksIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.25 2.75h6.2l3.3 3.3v7.2H3.25v-10.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M9.2 2.75v3.3h3.3M5.2 8.4h5.6M5.2 10.8h4.2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlanIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.25" y="3.25" width="11.5" height="9.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.25 6.25h11.5M5.25 6.25v6.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function SectionIcon({ id }: { id: SettingsSectionId }) {
  if (id === "members") return <MembersIcon />;
  if (id === "plan") return <PlanIcon />;
  if (id === "general") return <GeneralIcon />;
  if (id === "visual-styles") return <StylesIcon />;
  if (id === "prompt-packs") return <PromptPacksIcon />;
  return <BannedIcon />;
}

export function SettingsCard({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="flex flex-col gap-4 rounded-card border border-border bg-raised p-6 shadow-card"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold tracking-[-0.02em] text-text">{title}</h2>
        <p className="text-sm text-text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

export function SettingsChrome({
  showNav = true,
  children,
}: {
  showNav?: boolean;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollingRef = useRef(false);
  const [open, setOpen] = useState<SettingsSectionId>("members");

  useEffect(() => {
    if (!showNav) return;
    const root = scrollRef.current;
    if (!root) return;

    const nodes = settingsSections
      .map((section) => document.getElementById(section.id))
      .filter((node): node is HTMLElement => node instanceof HTMLElement);
    if (nodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (scrollingRef.current) return;
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
        const id = visible[0]?.target.id;
        if (id && isSettingsSectionId(id)) setOpen(id);
      },
      { root, rootMargin: "0px 0px -55% 0px", threshold: [0, 0.25, 0.5] },
    );

    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [showNav]);

  useEffect(() => {
    const id = window.location.hash.replace(/^#/, "");
    if (!id) return;
    const root = scrollRef.current;
    const target = document.getElementById(id);
    if (!root || !target) return;
    const top = target.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    root.scrollTop = Math.max(0, top);
  }, [showNav]);

  function choose(id: SettingsSectionId) {
    setOpen(id);
    const root = scrollRef.current;
    const target = document.getElementById(id);
    if (!root || !target) return;
    const top =
      target.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    const max = Math.max(0, root.scrollHeight - root.clientHeight);
    const next = Math.min(Math.max(0, top), max);
    if (Math.abs(root.scrollTop - next) < 2) return;
    scrollingRef.current = true;
    root.scrollTo({ top: next, behavior: "smooth" });

    const release = () => {
      scrollingRef.current = false;
      root.removeEventListener("scrollend", release);
    };
    root.addEventListener("scrollend", release);
    window.setTimeout(release, 4000);
  }

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] w-full overflow-hidden bg-canvas">
      {showNav ? (
        <nav aria-label="Settings" className="flex w-[220px] shrink-0 flex-col border-r border-border bg-raised p-4">
          <p className="px-2 pb-2 text-xs text-text-faint">{settingsGroupLabel}</p>
          <div className="flex flex-col gap-1">
            {settingsSections.map((section) => {
              const current = open === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  aria-current={current ? "true" : undefined}
                  onClick={() => choose(section.id)}
                  className={`flex h-9 items-center gap-2 rounded-control px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${current ? openRowClass : "text-text-muted hover:bg-raised-2"}`}
                >
                  <SectionIcon id={section.id} />
                  {section.label}
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
      <div ref={scrollRef} data-settings-scroll className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="flex w-full max-w-[880px] flex-col gap-4">
          {children}
          {showNav ? <div aria-hidden="true" className="h-[calc(100dvh-3.5rem)] shrink-0" /> : null}
        </div>
      </div>
    </div>
  );
}
