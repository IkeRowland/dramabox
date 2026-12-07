import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));

vi.mock("../../../src/app/(studio)/episodes/[episodeId]/merge/mix-actions", () => ({
  saveEpisodeMix: async () => ({ error: null, saved: false }),
}));

import { MergeExport } from "../../../src/components/merge/MergeExport";
import { commandArguments, filmArguments, loudnormTarget, volumeArguments } from "../../../src/lib/merge/ffmpeg";
import { dialogueMixGain, mixPlan, openMixGain, roomMixGain } from "../../../src/lib/merge/mix";
import { startMerge, type MergeCandidate } from "../../../src/lib/merge/plan";
import { roomNoneLabel } from "../../../src/lib/merge/surface";
import { buildShotPrompt, shotVideoPrompt, type ShotSpeechLine } from "../../../src/lib/prompts/build";
import { mergeSpeechBlock } from "../../../src/lib/shots/done";

function shot(
  id: string,
  number: number,
  status: string,
  storagePath: string | null,
  videoJobStatus: string | null,
): MergeCandidate {
  return { id, number, status, storagePath, videoJobStatus };
}

test("an on-camera line keeps the picture and a voice-over ducks the music", () => {
  const stem = "org/stems/on-camera.wav";
  const cue = "a door slams";
  const onCamera = mixPlan(
    [
      {
        number: 1,
        picturePath: "org/picture.mp4",
        durationMs: 4000,
        soundCue: cue,
        lines: [{ delivery: "on_camera", stemPath: stem }],
      },
    ],
    { musicPath: null, effectsPath: "org/fx.wav", roomPath: null },
  );
  expect(onCamera.picture.map((entry) => entry.path)).toEqual(["org/picture.mp4"]);
  expect(onCamera.speech).toEqual([]);
  expect(JSON.stringify(onCamera)).not.toContain(stem);
  expect(JSON.stringify(onCamera)).not.toContain(cue);
  expect(onCamera.cues).toEqual([{ shotNumber: 1, startMs: 0 }]);

  const voiceOver = mixPlan(
    [
      {
        number: 1,
        picturePath: "org/silent.mp4",
        durationMs: 2000,
        soundCue: "   ",
        lines: [],
      },
      {
        number: 2,
        picturePath: "org/talk.mp4",
        durationMs: 4000,
        soundCue: null,
        lines: [
          { delivery: "vo", stemPath: "org/lines/left.wav" },
          { delivery: "os", stemPath: "org/lines/open.wav" },
          { delivery: "phone", stemPath: "  " },
        ],
      },
    ],
    { musicPath: "org/beds/score.mp3", effectsPath: null, roomPath: null },
  );
  expect(voiceOver.speech.map((entry) => entry.path)).toEqual(["org/lines/left.wav", "org/lines/open.wav"]);
  expect(voiceOver.speech.map((entry) => entry.delivery)).toEqual(["vo", "os"]);
  expect(voiceOver.speech.every((entry) => entry.startMs === 2000)).toBe(true);
  expect(voiceOver.cues).toEqual([]);
  expect(voiceOver.room).toBeNull();
  const ducked = voiceOver.music?.spans.find((span) => span.gain === dialogueMixGain);
  expect(ducked).toEqual({ startMs: 2000, endMs: 6000, gain: dialogueMixGain });
  expect(voiceOver.music?.spans.some((span) => span.gain === openMixGain)).toBe(true);
  expect(dialogueMixGain).toBe("0.125");
  expect(openMixGain).toBe("0.25");
  expect(roomMixGain).toBe("0.063");
});

test("a missing voice-over blocks the merge and a silent shot does not", () => {
  const missing = [
    {
      id: "shot-vo",
      number: 4,
      videoOutput: "org/picture.mp4",
      lines: [{ id: "line-vo", delivery: "vo" as const, speechOutput: null, text: "I left." }],
    },
  ];
  expect(mergeSpeechBlock(missing)).toBe("This line has no speech clip: I left.");
  const inserted: string[][] = [];
  const blocked = startMerge({
    shots: [shot("shot-vo", 4, "picture_ready", "org/picture.mp4", "succeeded")],
    selectedIds: ["shot-vo"],
    speechShots: missing,
    insert: (ids) => {
      inserted.push([...ids]);
    },
  });
  expect(blocked).toEqual({ ok: false, status: 409, message: "This line has no speech clip: I left." });
  expect(inserted).toEqual([]);

  const silent = [{ id: "shot-b", number: 1, videoOutput: null, lines: [] }];
  expect(mergeSpeechBlock(silent)).toBeNull();
  const kept: string[][] = [];
  const started = startMerge({
    shots: [
      shot("shot-b", 1, "picture_ready", "org/broll.mp4", "succeeded"),
      shot("shot-vo", 4, "picture_ready", "org/picture.mp4", "succeeded"),
    ],
    selectedIds: ["shot-b"],
    speechShots: [
      ...silent,
      {
        id: "shot-vo",
        number: 4,
        videoOutput: "org/picture.mp4",
        lines: [{ id: "line-vo", delivery: "vo" as const, speechOutput: null, text: "I left." }],
      },
    ],
    insert: (ids) => {
      kept.push([...ids]);
    },
  });
  expect(started).toEqual({ ok: true, shotIds: ["shot-b"] });
  expect(kept).toEqual([["shot-b"]]);

  const route = readFileSync("src/app/api/episodes/[episodeId]/merge/route.ts", "utf8");
  const blockAt = route.indexOf("mergeSpeechBlock(");
  const insertAt = route.indexOf(".insert(");
  expect(blockAt).toBeGreaterThan(-1);
  expect(insertAt).toBeGreaterThan(blockAt);
  expect(route).toContain("credit_charge: 0");
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("lipsync_accepted");
  expect(route).not.toContain("grokVideo");
  for (const path of ["src/lib/shots/done.ts", "src/lib/merge/mix.ts", "src/lib/merge/ffmpeg.ts", "src/lib/merge/run.ts"]) {
    expect(readFileSync(path, "utf8")).not.toContain("lipsync_accepted");
  }
});

test("the video prompt fixture leaves the sound cue out and the mix gains are separate arguments", () => {
  const cue = "a door slams";
  const description = "Sub-shot 1. Ada stands by the window.\nSub-shot 2. The door stays shut.";
  const picture = buildShotPrompt(description, 8000, ["Ada"], "Room · Day", []);
  const lines: ShotSpeechLine[] = [
    {
      id: "on",
      speaker: "Ada",
      text: "Wait.",
      delivery: "on_camera",
      speechNote: "",
      speechSample: "",
    },
  ];
  const prompt = shotVideoPrompt(picture, lines);
  const payload = { prompt, generate_audio: true };
  expect(picture).not.toContain(cue);
  expect(prompt).not.toContain(cue);
  expect(JSON.stringify(payload)).not.toContain(cue);
  expect(JSON.stringify(payload)).not.toContain("sound_cue");
  expect(JSON.stringify(payload)).not.toContain("soundCue");

  const plain = filmArguments({
    inputs: ["org/picture.mp4"],
    width: 1280,
    height: 720,
    outputPath: "org/film.mp4",
  });
  const plainFilter = plain[plain.indexOf("-filter_complex") + 1] ?? "";
  expect(plainFilter.split(loudnormTarget).length - 1).toBe(1);
  expect(plainFilter).not.toContain("volume=");
  expect(plain.at(-1)).toBe("org/film.mp4");
  expect(volumeArguments()).toEqual(["volume", "0.125", "volume", "0.25", "volume", "0.063"]);
  expect(plain).toEqual(expect.arrayContaining(volumeArguments()));

  const speechFile = "C:\\audio\\left.wav";
  const musicFile = "C:\\audio\\score.mp3";
  const effectsFile = "C:\\audio\\fx.wav";
  const roomFile = "C:\\audio\\room.wav";
  const args = filmArguments({
    inputs: ["C:\\clips\\shot.mp4"],
    width: 1280,
    height: 720,
    outputPath: "C:\\out\\film.mp4",
    mix: {
      speech: [{ file: speechFile, startMs: 2000 }],
      musicFile,
      effectsFile,
      effectStarts: [2000],
      roomFile,
      dialogue: [{ startMs: 2000, endMs: 6000 }],
    },
  });
  expect(args[args.indexOf("volume") + 1]).toBe("0.125");
  expect(args).toContain("0.25");
  expect(args).toContain("0.063");
  expect(args.at(-1)).toBe("C:\\out\\film.mp4");
  expect(args).not.toContain("-an");
  const filter = args[args.indexOf("-filter_complex") + 1] ?? "";
  expect(filter.split(loudnormTarget).length - 1).toBe(1);
  expect(filter.match(/scale=/g)?.length).toBe(1);
  expect(filter).toContain("volume=0.125");
  expect(filter).toContain("volume=0.25");
  expect(filter).toContain("volume=0.063");
  expect(filter).toContain("adelay=2000|2000");
  expect(filter).not.toContain(cue);
  expect(filter).not.toContain(speechFile);
  expect(filter).not.toContain(musicFile);
  for (const file of [speechFile, musicFile, effectsFile, roomFile]) {
    expect(args[args.indexOf(file) - 1]).toBe("-i");
  }

  const command = commandArguments(args);
  expect(command.filter((item) => item === "volume")).toEqual([]);
  expect(command.at(-1)).toBe("C:\\out\\film.mp4");
  const mixed = command[command.indexOf("-filter_complex") + 1] ?? "";
  expect(mixed).toContain("volume=0.125");
  expect(mixed.split(loudnormTarget).length - 1).toBe(1);

  const html = renderToStaticMarkup(
    createElement(MergeExport, { episodeId: "episode-1", projectId: "project-1" }),
  );
  expect(html).toContain("Music");
  expect(html).toContain("Effects");
  expect(html).toContain("Room");
  expect(html).toContain(roomNoneLabel);
  expect(html).toContain('accept="audio/*"');
  expect(html).toContain('data-mix-slot="music"');
  expect(html).toContain('data-mix-slot="effects"');
  expect(html).toContain('data-mix-slot="room"');
  expect(html.indexOf("data-mix-beds")).toBeLessThan(html.indexOf("data-shot-grid"));

  const attached = renderToStaticMarkup(
    createElement(MergeExport, { episodeId: "episode-1", projectId: "project-1", roomAttached: true }),
  );
  expect(attached).not.toContain(roomNoneLabel);
});
