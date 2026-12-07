export function canReadFilm(memberOrganizationId: string, filmOrganizationId: string): boolean {
  if (memberOrganizationId.trim() === "" || filmOrganizationId.trim() === "") return false;
  return memberOrganizationId === filmOrganizationId;
}

export function filmStoragePathForMember(input: {
  memberOrganizationId: string;
  filmOrganizationId: string;
  episodeId: string;
  filmEpisodeId: string;
  storagePath: string | null | undefined;
}): string | null {
  if (!canReadFilm(input.memberOrganizationId, input.filmOrganizationId)) return null;
  if (input.episodeId.trim() === "" || input.filmEpisodeId !== input.episodeId) return null;
  if (typeof input.storagePath !== "string") return null;
  const path = input.storagePath.trim();
  return path === "" ? null : path;
}
