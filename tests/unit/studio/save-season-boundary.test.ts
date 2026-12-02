import { expect, test } from "vitest";
import {
  mapSeasonBoundaryError,
  parseSeasonBoundary,
} from "../../../src/lib/studio/season-boundary";

const episodeId = "22222222-2222-4222-8222-222222222222";

test("a season ending accepts the episode and the text only", () => {
  expect(parseSeasonBoundary({ episodeId, boundary: "The reunion" })).toEqual({
    episodeId,
    boundary: "The reunion",
  });
  expect(
    parseSeasonBoundary({ episodeId, boundary: "The reunion", organizationId: episodeId }),
  ).toBeNull();
  expect(parseSeasonBoundary({ episodeId, boundary: "", seasonId: episodeId })).toBeNull();
  expect(parseSeasonBoundary({ episodeId, boundary: "The reunion", script: "INT. ROOM" })).toBeNull();
});

test("season ending errors use the first line", () => {
  expect(mapSeasonBoundaryError("not_authenticated")).toEqual({
    code: "unauthenticated",
    message: "You need to sign in.",
  });
  expect(mapSeasonBoundaryError("forbidden")).toEqual({
    code: "forbidden",
    message: "You are not in an organization.",
  });
  expect(mapSeasonBoundaryError("season_not_found")).toEqual({
    code: "validation",
    message: "That season could not be found.",
  });
  expect(mapSeasonBoundaryError("invalid_boundary\nCONTEXT: 1")).toEqual({
    code: "validation",
    message: "The season ending is one line.",
  });
  expect(mapSeasonBoundaryError("script_locked")).toBeNull();
});
