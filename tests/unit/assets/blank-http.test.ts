import { expect, test } from "vitest";
import { mapBlankRpcError, parseDecideBlankBody } from "../../../src/lib/assets/blank-http";

const episodeId = "00000000-0000-4000-8000-000000000001";
const assetId = "00000000-0000-4000-8000-000000000002";

test("a blank decision is one line and unknown fields are rejected", () => {
  expect(parseDecideBlankBody({ episodeId, assetId, field: "hair", decision: "  short black hair  " })).toEqual({
    ok: true,
    value: { episodeId, assetId, field: "hair", decision: "short black hair" },
  });
  expect(parseDecideBlankBody({ episodeId, assetId, field: "hair", decision: "short\nblack" })).toEqual({ ok: false });
  expect(parseDecideBlankBody({ episodeId, assetId, field: "hair", decision: "   " })).toEqual({ ok: false });
  expect(parseDecideBlankBody({ episodeId, assetId, field: "motive", decision: "revenge" })).toEqual({ ok: false });
  expect(mapBlankRpcError("blank_decision")).toEqual({
    status: 400,
    code: "validation",
    message: "Enter one line.",
  });
});
