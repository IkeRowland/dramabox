import { expect, test } from "vitest";
import { mapSiteRpcError, parseSiteBody } from "../../../src/lib/assets/site-http";

const episodeId = "11111111-1111-4111-8111-111111111111";
const assetId = "22222222-2222-4222-8222-222222222222";
const siteId = "33333333-3333-4333-8333-333333333333";

test("a site save trims the lines and rejects a blank or a crossed field", () => {
  const parsed = parseSiteBody({
    episodeId,
    assetId,
    siteId,
    side: "exterior",
    materials: "  teak panels  ",
    condition: " kept ",
  });
  expect(parsed).toEqual({
    ok: true,
    value: {
      episodeId,
      assetId,
      siteId,
      side: "exterior",
      materials: "teak panels",
      condition: "kept",
    },
  });
  expect(parseSiteBody({ episodeId, assetId, siteId, side: "interior", materials: " ", condition: "kept" })).toEqual({
    ok: false,
  });
  expect(
    parseSiteBody({
      episodeId,
      assetId,
      siteId,
      side: "exterior",
      materials: "teak",
      condition: "kept",
      placeId: siteId,
    }),
  ).toEqual({ ok: false });
  expect(mapSiteRpcError("site_not_found")?.status).toBe(404);
  expect(mapSiteRpcError("blank_site")?.message).toBe("Check the text and try again.");
});
