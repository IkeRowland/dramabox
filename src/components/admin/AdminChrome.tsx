"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const openRowClass =
  "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent";

const sections = [
  { href: "/admin", label: "Operations", exact: true },
  { href: "/admin/jobs", label: "Jobs", exact: false },
  { href: "/admin/audit", label: "Audit", exact: false },
  { href: "/admin/accounts", label: "Accounts", exact: false },
  { href: "/admin/billing", label: "Billing", exact: false },
  { href: "/admin/models", label: "Models", exact: false },
  { href: "/admin/providers", label: "Providers", exact: false },
] as const;

function OperationsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2.5 12.5V8.5M6.5 12.5V5.5M10.5 12.5V3.5M14 12.5H2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function JobsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.5" y="3" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 7h6M5 10h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function AuditIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 2.75h5.2L12.5 6v7.25H4V2.75Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M9 2.75V6h3.5M6 8.5h4M6 11h2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AccountsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="6" cy="5.25" r="1.9" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11" cy="6" r="1.45" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.6 12.4c.45-2.05 1.95-3.05 3.4-3.05s2.95 1 3.4 3.05" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M10.1 9.5c1.05.2 1.9.95 2.3 2.9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function BillingIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.25" y="3.75" width="11.5" height="8.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.25 6.75h11.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function ModelsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 2.25 9.4 6.1 13.4 6.3 10.3 8.7 11.3 12.6 8 10.6 4.7 12.6 5.7 8.7 2.6 6.3 6.6 6.1 8 2.25Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function ProvidersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.75 12.25 3.5v3.6c0 2.7-1.8 4.6-4.25 5.75C5.55 11.7 3.75 9.8 3.75 7.1V3.5L8 1.75Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function SectionIcon({ href }: { href: (typeof sections)[number]["href"] }) {
  if (href === "/admin") return <OperationsIcon />;
  if (href === "/admin/jobs") return <JobsIcon />;
  if (href === "/admin/audit") return <AuditIcon />;
  if (href === "/admin/accounts") return <AccountsIcon />;
  if (href === "/admin/billing") return <BillingIcon />;
  if (href === "/admin/models") return <ModelsIcon />;
  return <ProvidersIcon />;
}

function isCurrent(pathname: string, href: string, exact: boolean) {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] w-full overflow-hidden bg-canvas">
      <nav aria-label="Admin" className="flex w-[220px] shrink-0 flex-col border-r border-border bg-raised p-4">
        <p className="px-2 pb-2 text-xs text-text-faint">Admin</p>
        <div className="flex flex-col gap-1">
          {sections.map((section) => {
            const current = isCurrent(pathname, section.href, section.exact);
            return (
              <Link
                key={section.href}
                href={section.href}
                aria-current={current ? "page" : undefined}
                className={`flex h-9 items-center gap-2 rounded-control px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${current ? openRowClass : "text-text-muted hover:bg-raised-2"}`}
              >
                <SectionIcon href={section.href} />
                {section.label}
              </Link>
            );
          })}
        </div>
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}
