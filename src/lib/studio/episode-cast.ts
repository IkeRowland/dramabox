type CastQuery = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): {
        eq(column: string, value: string): PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
  };
};

function episodeHasKind(rows: unknown, kind: "character" | "scene"): boolean {
  if (!Array.isArray(rows)) return false;
  return rows.some((row) => {
    if (!row || typeof row !== "object") return false;
    const embedded = (row as { assets?: { kind?: unknown } | { kind?: unknown }[] | null }).assets;
    const asset = Array.isArray(embedded) ? embedded[0] : embedded;
    return Boolean(asset && asset.kind === kind);
  });
}

export async function readEpisodeCastKinds(
  supabase: unknown,
  episodeId: string,
  organizationId: string,
): Promise<{ hasCharacter: boolean; hasScene: boolean }> {
  const client = supabase as CastQuery;
  const castRead = await client
    .from("episode_assets")
    .select("assets(kind)")
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId);
  const rows = castRead.error ? [] : castRead.data;
  return {
    hasCharacter: episodeHasKind(rows, "character"),
    hasScene: episodeHasKind(rows, "scene"),
  };
}
