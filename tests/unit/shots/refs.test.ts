import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import type { Fact } from "../../../src/lib/domain/fact";
import {
  approvedImageFileId,
  boundAssetChip,
  frameAspectMismatch,
  frameUploadDecision,
  referenceFactBlock,
  spokenLineInsertForReference,
  videoReferenceIds,
} from "../../../src/lib/shots/refs";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const greyCoat: Fact = {
  id: "fact-coat",
  episodeId: "ep",
  kind: "wardrobe",
  subject: "Ada",
  statement: "grey coat",
  stillTrue: true,
  sourceEpisodeId: "ep",
  fromScene: "S01",
  untilScene: null,
};

test("a styling that lacks grey coat blocks the reference and leaves that id out of the video list", () => {
  const blocked = referenceFactBlock({
    subject: "Ada",
    styling: "navy suit",
    description: "",
    facts: [greyCoat],
  });
  expect(blocked).toEqual({
    blocked: true,
    blockReason: "This reference contradicts Ada: grey coat",
  });
  expect(
    referenceFactBlock({
      subject: "Ada",
      styling: "Ada wears a grey coat",
      description: "",
      facts: [greyCoat],
    }).blocked,
  ).toBe(false);

  const ids = videoReferenceIds([
    { id: "ref-coat", kind: "image", assetFileId: "file-coat", blocked: true },
    { id: "ref-start", kind: "first_frame", assetFileId: "file-start", blocked: false },
    { id: "ref-end", kind: "last_frame", assetFileId: "file-end", blocked: false },
    { id: "ref-extra", kind: "video", assetFileId: null, storagePath: "org/proj/ep/shot/file-extra", blocked: false },
  ]);
  expect(ids).toEqual(["file-start", "file-end", "file-extra"]);
  expect(ids).not.toContain("file-coat");
  expect(ids).not.toContain("ref-coat");
});

test("an audio ref produces no spoken-line insert", () => {
  expect(spokenLineInsertForReference({ kind: "audio" })).toBeNull();
  expect(spokenLineInsertForReference({ kind: "image" })).toBeNull();
  const action = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/ref-actions.ts", "utf8");
  const body = action.slice(action.indexOf("export async function saveShotReference"));
  expect(body.indexOf("requireMember()")).toBeGreaterThan(-1);
  expect(body.indexOf("requireMember()")).toBeLessThan(body.indexOf("createAdminClient("));
  expect(action).toContain("spokenLineInsertForReference");
  expect(action).not.toContain("spoken_lines");
  expect(action).not.toContain("speaker_asset_id");
  const sql = readFileSync("supabase/migrations/20261205150000_shot_refs.sql", "utf8");
  expect(sql).toContain("enable row level security");
  expect(sql).toContain("organization_id in (select private.caller_organization_ids())");
  expect(sql).toContain("where kind = 'first_frame'");
  expect(sql).toContain("where kind = 'last_frame'");
  expect(sql).not.toContain("speaker");
});

test("a character with no file id renders Blocked and the asset href", () => {
  expect(approvedImageFileId("character", [])).toBeNull();
  const chip = boundAssetChip({
    episodeId: "ep-1",
    name: "Ada",
    fileId: approvedImageFileId("character", []),
  });
  expect(chip).toEqual({
    name: "Ada",
    blocked: true,
    href: "/episodes/ep-1/assets",
    word: "Blocked",
  });
  expect(boundAssetChip({ episodeId: "ep-1", name: "Bo", fileId: "file-bo" }).blocked).toBe(false);

  const html = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep-1",
      projectId: "project-1",
      shots: [
        {
          id: "shot-1",
          number: 1,
          description: "Ada waits.",
          atmosphere: "Quiet.",
          shotType: "medium",
          cameraAngle: "eye level",
          cameraMovement: "hold",
          durationMs: 8000,
          videoPrompt: "Ada waits.",
          spokenLines: [],
          references: [
            { id: "ada", name: "Ada", fileId: null },
            { id: "bo", name: "Bo", fileId: "file-bo" },
          ],
        },
      ],
      selectedShotId: "shot-1",
    }),
  );
  expect(html).toContain("Ada</span><span>Blocked</span>");
  expect(html).toContain('href="/episodes/ep-1/assets"');
  expect(html).toContain(">Bo</span>");
  expect(html).not.toContain("Bo</span><span>Blocked</span>");
  expect(html).toContain("First frame");
  expect(html).toContain("Last frame");
  expect(html).toContain("Extra reference");
  expect(html).toContain("Audio");
});

test("an upload aspect 16:9 on a 9:16 project is refused", () => {
  const refused = frameUploadDecision({ aspectRatio: "16:9", projectAspectRatio: "9:16" });
  expect(refused).toEqual({ ok: false, message: frameAspectMismatch });
  expect(frameAspectMismatch).toBe("That frame does not match the project aspect ratio.");
  expect(frameUploadDecision({ aspectRatio: "9:16", projectAspectRatio: "9:16" })).toEqual({ ok: true });
  const action = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/ref-actions.ts", "utf8");
  expect(action).toContain("frameUploadDecision");
  expect(action).not.toContain("api.x.ai");
});
