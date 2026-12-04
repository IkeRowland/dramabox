import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { mapSpeechRpcError, parseSaveSpeechBody } from "../../../src/lib/assets/speech-http";

const episodeId = "00000000-0000-4000-8000-000000000001";
const assetId = "00000000-0000-4000-8000-000000000002";

test("a speech save keeps one line each and rejects a voice id", () => {
  expect(
    parseSaveSpeechBody({
      episodeId,
      assetId,
      speechNote: "  Short sentences.  ",
      speechSample: " I said leave it. ",
    }),
  ).toEqual({
    ok: true,
    value: {
      episodeId,
      assetId,
      speechNote: "Short sentences.",
      speechSample: "I said leave it.",
    },
  });
  expect(
    parseSaveSpeechBody({
      episodeId,
      assetId,
      speechNote: "",
      speechSample: "",
    }),
  ).toEqual({
    ok: true,
    value: { episodeId, assetId, speechNote: "", speechSample: "" },
  });
  expect(
    parseSaveSpeechBody({
      episodeId,
      assetId,
      speechNote: "Short\nsentences.",
      speechSample: "I said leave it.",
    }),
  ).toEqual({ ok: false });
  expect(
    parseSaveSpeechBody({
      episodeId,
      assetId,
      speechNote: "Short sentences.",
      speechSample: "I said leave it.",
      voiceId: "voice-1",
      audio: "clip.wav",
    }),
  ).toEqual({ ok: false });
  expect(mapSpeechRpcError("speech_line")).toEqual({
    status: 400,
    code: "validation",
    message: "Keep the note and the sample on one line each.",
  });

  const route = readFileSync("src/app/api/projects/[projectId]/speech/route.ts", "utf8");
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/page.tsx", "utf8");
  expect(route).not.toContain("Date.now");
  expect(page).not.toContain("Date.now");
  expect(route).not.toContain("voice_id");
  expect(route).not.toContain("voice_ref");
  expect(route).not.toContain("enqueue");
  expect(page).not.toContain("voice_ref");
});
