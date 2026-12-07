import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import type { Fact } from "../../../src/lib/domain/fact";
import { enqueue } from "../../../src/lib/jobs/enqueue";
import { coveringFactInstruction } from "../../../src/lib/facts/span";
import { planVideoBatch } from "../../../src/lib/shots/batch";
import { motionTestPrompt } from "../../../src/lib/shots/motion";
import {
  referenceSpanBlock,
  sceneNumberForShot,
  shotFactLines,
} from "../../../src/lib/shots/scene-state";
import { shotStillPayload } from "../../../src/lib/shots/still";
import { fullShotPayload } from "../../../src/lib/shots/video";
import { videoReferenceIds } from "../../../src/lib/shots/refs";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const dry = "The coat is dry";
const wet = "The coat is wet";
const script = ["## S01 | INT · Office | Day", "## S04 | EXT · Street | Night", ""].join("\n");

function coat(statement: string, fromScene: string, untilScene: string | null, stillTrue: boolean): Fact {
  return {
    id: statement,
    episodeId: "ep",
    kind: "wardrobe",
    subject: "Ada",
    statement,
    stillTrue,
    sourceEpisodeId: "ep",
    fromScene,
    untilScene,
  };
}

const facts: Fact[] = [
  coat(dry, "S01", "S04", false),
  coat(wet, "S04", null, true),
  {
    id: "motive",
    episodeId: "ep",
    kind: "motive",
    subject: "Ada",
    statement: "Ada wants the key.",
    stillTrue: true,
    sourceEpisodeId: "ep",
    fromScene: "S01",
    untilScene: null,
  },
];

function stillPrompt(): string {
  return shotStillPayload({
    description: "Sub-shot 1. Ada stands by the door.\nSub-shot 2. The letter is on the table.",
    durationMs: 12000,
    scene: "Street",
    props: ["Letter"],
    soundCue: "Rain on the street.",
    cameraSide: "a",
    aspectRatio: "16:9",
    factLines: shotFactLines(facts, "S04"),
    characters: [
      {
        name: "Ada",
        screenDirection: "left",
        lookTarget: null,
        blocked: true,
        files: [{ id: "dry-sheet", role: "front", storagePath: "org/project/library/job/sheet", approved: true }],
      },
    ],
  }).prompt;
}

test("an S04 shot keeps the wet coat, blocks the dry sheet, and inserts no video job", async () => {
  expect(sceneNumberForShot({ script, location: "Street", time: "Night" })).toBe("S04");
  expect(sceneNumberForShot({ script, location: "Office", time: "Day" })).toBe("S01");
  expect(
    sceneNumberForShot({
      script: "## S01 | EXT · Street | Night\n## S04 | EXT · Street | Night\n",
      location: "Street",
      time: "Night",
    }),
  ).toBeNull();
  expect(
    sceneNumberForShot({
      script: "## S01 | EXT · Street | Night\n## S04 | EXT · Street | Night\n",
      location: "Street",
      time: "Night",
      stored: "S04",
    }),
  ).toBe("S04");

  const lines = shotFactLines(facts, "S04");
  expect(lines.join("\n")).toContain(wet);
  expect(lines.join("\n")).toContain(coveringFactInstruction);
  expect(lines.join("\n")).not.toContain(dry);
  expect(lines.join("\n")).not.toContain("Ada wants the key.");
  expect(shotFactLines(facts, "")).toEqual([]);

  const prompt = stillPrompt();
  expect(prompt).toContain(wet);
  expect(prompt).toContain("Use the fact that covers this scene. Do not use a state from a later scene.");
  expect(prompt).not.toContain(dry);
  expect(prompt).not.toContain("Rain on the street.");

  const block = referenceSpanBlock({
    statement: dry,
    facts,
    sceneNumber: "S04",
    subject: "Ada",
  });
  expect(block).toEqual({
    blocked: true,
    blockReason: `This reference shows a different state: ${dry}.`,
  });
  expect(
    referenceSpanBlock({ statement: wet, facts, sceneNumber: "S04", subject: "Ada" }).blocked,
  ).toBe(false);

  const payload = shotStillPayload({
    description: "Sub-shot 1. Ada stands by the door.\nSub-shot 2. The letter is on the table.",
    durationMs: 12000,
    scene: "Street",
    props: [],
    soundCue: null,
    cameraSide: "a",
    aspectRatio: "16:9",
    factLines: lines,
    characters: [
      {
        name: "Ada",
        screenDirection: "left",
        lookTarget: null,
        blocked: true,
        files: [{ id: "dry-sheet", role: "front", storagePath: "org/project/ep/job/sheet", approved: true }],
      },
    ],
  });
  expect(payload.fileIds).not.toContain("dry-sheet");
  expect(
    videoReferenceIds([{ id: "dry-ref", kind: "image", assetFileId: "dry-sheet", blocked: true }]),
  ).not.toContain("dry-sheet");

  const inserted: unknown[] = [];
  const insert = async (row: unknown) => {
    inserted.push(row);
  };
  const video = await enqueue(
    {
      organizationId: "org",
      stage: "video",
      shotId: "shot-s04",
      status: "motion_accepted",
      blockReason: block.blockReason,
      coverageOverride: false,
    },
    { insert },
  );
  const motion = await enqueue(
    {
      organizationId: "org",
      stage: "motion",
      shotId: "shot-s04",
      status: "still_approved",
      blockReason: block.blockReason,
      coverageOverride: false,
    },
    { insert },
  );
  const still = await enqueue(
    {
      organizationId: "org",
      stage: "still",
      shotId: "shot-s04",
      status: "ready",
      blockReason: block.blockReason,
      coverageOverride: false,
    },
    { insert },
  );
  expect(video).toEqual({ ok: false, message: block.blockReason });
  expect(motion.ok).toBe(false);
  expect(still.ok).toBe(false);
  expect(inserted).toEqual([]);

  const opened = await enqueue(
    {
      organizationId: "org",
      stage: "video",
      shotId: "shot-s04",
      status: "motion_accepted",
      blockReason: block.blockReason,
      coverageOverride: true,
    },
    { insert },
  );
  expect(opened).toEqual({ ok: true });
  expect(inserted).toHaveLength(1);

  expect(
    planVideoBatch(
      [
        {
          id: "shot-s04",
          number: 4,
          durationMs: 12000,
          status: "motion_accepted",
          blockReason: block.blockReason,
          coverageOverride: true,
          characterSheetApprovedAt: ["2026-12-07T00:00:00.000Z"],
          sceneHasApprovedStill: true,
        },
      ],
      0,
      2,
    ),
  ).toEqual([]);

  const motionPrompt = motionTestPrompt({
    picturePrompt: prompt,
    soundCue: null,
    lines: [],
    stillTakeId: "take-still",
    sourceStillPath: "org/project/episode/job/still.png",
  }).prompt;
  const fullPrompt = fullShotPayload({
    picturePrompt: prompt,
    soundCue: null,
    lines: [],
    stillTakeId: "take-still",
    durationMs: 12000,
    refs: [],
  }).prompt;
  expect(motionPrompt).toContain(wet);
  expect(motionPrompt).not.toContain(dry);
  expect(fullPrompt).toContain(wet);
  expect(fullPrompt).not.toContain(dry);

  const html = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      projectId: "project",
      shots: [
        {
          id: "shot-s04",
          number: 4,
          description: "Sub-shot 1. Ada stands by the door.\nSub-shot 2. The letter is on the table.",
          atmosphere: "Rain.",
          shotType: "medium",
          cameraAngle: "eye level",
          cameraMovement: "hold",
          durationMs: 12000,
          videoPrompt: prompt,
          spokenLines: [],
          references: [
            { id: "ada", name: "Ada", fileId: "dry-sheet", blocked: true, blockReason: block.blockReason },
          ],
          status: "ready",
          blockReason: block.blockReason,
          characterSheetApprovedAt: ["2026-12-07T00:00:00.000Z"],
          sceneHasApprovedStill: true,
        },
      ],
      selectedShotId: "shot-s04",
    }),
  );
  expect(html).toContain(`This reference shows a different state: ${dry}`);
  expect(html).toContain(">Ada</span><span>Blocked</span>");
  expect(html).not.toContain('text-xs text-text">Ada</span>');
  expect(html).not.toContain("Fix direction");
});
