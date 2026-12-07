import { expect, test } from "vitest";
import { resolveMarkDone } from "../../../src/lib/merge/mark-done";
import type { DoneShot } from "../../../src/lib/shots/done";
import { isLastEpisode } from "../../../src/lib/studio/frame";

const missingSpeech: DoneShot[] = [
  {
    id: "shot-1",
    number: 2,
    videoOutput: "ready",
    lines: [{ id: "line-1", delivery: "vo", speechOutput: null, text: "Wait here" }],
  },
];

const clearEpisode: DoneShot[] = [
  {
    id: "shot-1",
    number: 2,
    videoOutput: "ready",
    lines: [{ id: "line-1", delivery: "on_camera", speechOutput: null, text: "Go" }],
  },
];

test("a missing speech clip does not change status", () => {
  const result = resolveMarkDone({
    done: true,
    currentStatus: "locked",
    scriptLockedAt: "2026-12-01T00:00:00.000Z",
    shots: missingSpeech,
  });
  expect(result.changed).toBe(false);
  if (result.changed) return;
  expect(result.status).toBe("locked");
  expect(result.message).toBe("This line has no speech clip: Wait here");
});

test("a clear episode sets done", () => {
  expect(
    resolveMarkDone({
      done: true,
      currentStatus: "locked",
      scriptLockedAt: "2026-12-01T00:00:00.000Z",
      shots: clearEpisode,
    }),
  ).toEqual({ changed: true, status: "done" });
});

test("undo with a lock timestamp sets locked", () => {
  expect(
    resolveMarkDone({
      done: false,
      currentStatus: "done",
      scriptLockedAt: "2026-12-01T00:00:00.000Z",
      shots: clearEpisode,
    }),
  ).toEqual({ changed: true, status: "locked" });
});

test("undo without a lock timestamp sets draft", () => {
  expect(
    resolveMarkDone({
      done: false,
      currentStatus: "done",
      scriptLockedAt: null,
      shots: clearEpisode,
    }),
  ).toEqual({ changed: true, status: "draft" });
});

test("the last episode still shows the season boundary", () => {
  expect(isLastEpisode(2, 2)).toBe(true);
});
