import type { ReactNode } from "react";
import { SecondaryButton } from "../ui/SecondaryButton";
import {
  addAssetDisabledSuffix,
  addAssetLabel,
  assetActionDisabledSuffix,
  assetGroups,
  assetTitle,
  assetToolbar,
  cardActionDisabledSuffix,
  emptyField,
  generateAssetLabel,
  groupCountLabel,
  readyTotalLabel,
  uploadAssetLabel,
  type AssetGroupIcon,
} from "../../lib/assets/production";

export function AssetProduction({ children }: { children?: ReactNode }) {
  return (
    <section data-asset-production className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-base font-bold text-text">{assetTitle}</h1>
          <p className="text-sm text-text-muted tabular-nums">{readyTotalLabel}</p>
        </div>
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
      </div>
      {assetGroups.map((group, index) => (
        <section key={group.id} aria-labelledby={`asset-group-${group.id}`} className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <h2 id={`asset-group-${group.id}`} className="text-sm font-bold text-text">
              {group.label}
            </h2>
            <p className="text-sm text-text-muted tabular-nums">{groupCountLabel}</p>
            <DisabledPill
              label={addAssetLabel}
              suffix={` for ${group.label}${addAssetDisabledSuffix}`}
              compact
            />
          </div>
          {index === 0 && children ? <div>{children}</div> : null}
          <div className="grid grid-cols-4 gap-4">
            <EmptyAssetCard id={group.id} label={group.label} icon={group.icon} />
          </div>
        </section>
      ))}
    </section>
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
