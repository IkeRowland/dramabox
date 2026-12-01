import Link from "next/link";

export function AssetLibraryPanel({ scriptHref }: { scriptHref: string | null }) {
  return (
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
  );
}
