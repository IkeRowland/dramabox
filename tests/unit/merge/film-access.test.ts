import { expect, test } from "vitest";
import { canReadFilm, filmStoragePathForMember } from "../../../src/lib/merge/access";

const stored = "org-b/episodes/film.mp4";

test("another organization cannot read the film path", () => {
  expect(canReadFilm("org-a", "org-b")).toBe(false);
  expect(canReadFilm("", "org-b")).toBe(false);
  expect(canReadFilm("org-a", "")).toBe(false);
  expect(canReadFilm("", "")).toBe(false);
  expect(canReadFilm("   ", "org-b")).toBe(false);

  const denied = filmStoragePathForMember({
    memberOrganizationId: "org-a",
    filmOrganizationId: "org-b",
    episodeId: "episode-1",
    filmEpisodeId: "episode-1",
    storagePath: stored,
  });
  const empty = filmStoragePathForMember({
    memberOrganizationId: "",
    filmOrganizationId: "",
    episodeId: "episode-1",
    filmEpisodeId: "episode-1",
    storagePath: stored,
  });

  expect(denied).toBeNull();
  expect(empty).toBeNull();
  expect(denied ?? "").not.toContain(stored);
  expect(empty ?? "").not.toContain(stored);
});

test("the same organization can read its own film path", () => {
  expect(canReadFilm("org-a", "org-a")).toBe(true);
  expect(
    filmStoragePathForMember({
      memberOrganizationId: "org-a",
      filmOrganizationId: "org-a",
      episodeId: "episode-1",
      filmEpisodeId: "episode-1",
      storagePath: "org-a/episodes/film.mp4",
    }),
  ).toBe("org-a/episodes/film.mp4");
});
