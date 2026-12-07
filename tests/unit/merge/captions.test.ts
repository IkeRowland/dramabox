import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));

import { MergeExport } from "../../../src/components/merge/MergeExport";
import { captionBodySchema, captionTrack, titleBodySchema } from "../../../src/lib/merge/captions";
import { commandArguments, filmArguments, loudnormTarget } from "../../../src/lib/merge/ffmpeg";
import { captionsObjectPath } from "../../../src/lib/merge/plan";
import { buildShotPrompt } from "../../../src/lib/prompts/build";
import { addTitleLabel, captionsTitle } from "../../../src/lib/merge/surface";

const title = "Cold open";

test("captions come from the spoken lines and a title is one drawtext argument", () => {
  const spoken = [
    { id: "line-vo", delivery: "vo" as const, text: "I left." },
    { id: "line-on", delivery: "on_camera" as const, text: "Wait." },
  ];
  const vtt = captionTrack([{ durationMs: 4000, lines: spoken }]);
  const cues = vtt.trim().split("\n\n").slice(1);
  const voice = cues.find((cue) => cue.includes("Voice-over: I left."));
  const camera = cues.find((cue) => cue.includes("Wait."));
  expect(vtt.startsWith("WEBVTT")).toBe(true);
  expect(voice).toContain("Voice-over: I left.");
  expect(voice).toContain("00:00:00.000 --> 00:00:02.000");
  expect(camera).toContain("Wait.");
  expect(camera).not.toContain("Voice-over:");
  expect(spoken[0]?.text).toBe("I left.");
  expect(spoken[1]?.text).toBe("Wait.");

  const off = captionTrack([
    {
      durationMs: 2000,
      lines: [
        { id: "line-os", delivery: "os", text: "Behind you." },
        { id: "line-phone", delivery: "phone", text: "Pick up." },
      ],
    },
  ]);
  expect(off).toContain("Behind you.");
  expect(off).toContain("Pick up.");
  expect(off).not.toContain("Voice-over:");

  const editedSource = [{ id: "line-vo", delivery: "vo" as const, text: "I left." }];
  const edited = captionTrack([{ durationMs: 2000, lines: editedSource }], [
    { lineId: "line-vo", text: "I stayed.", placement: "top" },
  ]);
  expect(edited).toContain("Voice-over: I stayed.");
  expect(edited).not.toContain("I left.");
  expect(editedSource[0]?.text).toBe("I left.");
  expect(edited).not.toContain(".mp4");

  const picture = buildShotPrompt(
    "Sub-shot 1. Ada stands by the window.\nSub-shot 2. The door stays shut.",
    8000,
    ["Ada"],
    "Room · Day",
    [],
  );
  expect(picture.length).toBeGreaterThan(0);
  expect(picture).not.toContain(title);
  expect(picture).not.toContain("buildShotPrompt");

  const outputPath = "org/project/episode/films/job/film.mp4";
  const args = filmArguments({
    inputs: ["picture.mp4"],
    width: 1280,
    height: 720,
    outputPath,
    titles: [{ text: title, startMs: 0, endMs: 2000, placement: "top" }],
  });
  expect(args.filter((item) => item === title)).toEqual([title]);
  expect(args).not.toContain("buildShotPrompt");
  expect(args).not.toContain("-an");
  expect(args.at(-1)).toBe(outputPath);
  const filter = args[args.indexOf("-filter_complex") + 1] ?? "";
  expect(filter.split(loudnormTarget).length - 1).toBe(1);
  expect(filter).toContain("drawtext=text='Cold open'");
  expect(filter).not.toContain("buildShotPrompt");
  const command = commandArguments(args);
  expect(command.filter((item) => item === title)).toEqual([]);
  expect(command.at(-1)).toBe(outputPath);
  expect((command[command.indexOf("-filter_complex") + 1] ?? "").includes("drawtext=")).toBe(true);
  expect(captionsObjectPath(outputPath)).toBe("org/project/episode/films/job/captions.vtt");

  expect(titleBodySchema.safeParse({ text: "  ", startMs: 0, endMs: 2000, placement: "top" }).success).toBe(false);
  expect(titleBodySchema.safeParse({ text: title, startMs: 0, endMs: 2000, placement: "top" }).success).toBe(true);
  expect(
    titleBodySchema.safeParse({ text: title, startMs: 0, endMs: 2000, placement: "top", extra: true }).success,
  ).toBe(false);
  expect(captionBodySchema.safeParse({ lineId: "not-a-line", text: "Wait.", placement: "bottom" }).success).toBe(false);

  const ffmpeg = readFileSync("src/lib/merge/ffmpeg.ts", "utf8");
  const captions = readFileSync("src/lib/merge/captions.ts", "utf8");
  const http = readFileSync("src/lib/merge/http.ts", "utf8");
  const titlesRoute = readFileSync("src/app/api/episodes/[episodeId]/titles/route.ts", "utf8");
  const captionsRoute = readFileSync("src/app/api/episodes/[episodeId]/films/[mergeId]/captions/route.ts", "utf8");
  const captionSave = readFileSync("src/app/api/episodes/[episodeId]/captions/route.ts", "utf8");
  expect(ffmpeg).toContain("shell: false");
  expect(ffmpeg).not.toContain("shell: true");
  expect(ffmpeg).not.toContain("buildShotPrompt");
  expect(ffmpeg).not.toContain("grokImage");
  expect(captions).not.toContain("readFile");
  expect(captions).not.toContain("ocr");
  expect(captions).not.toContain("grokImage");
  expect(http).toContain("requireMember()");
  expect(http).toContain('export const textValidationMessage = "Check the text and try again."');
  expect(http).toContain('export const missingFilmMessage = "That film could not be found."');
  expect(titlesRoute).toContain('mergeApiError(400, "validation", textValidationMessage)');
  expect(captionsRoute).toContain("requireEpisodeMember");
  expect(captionsRoute).toContain("text/vtt");
  expect(captionsRoute).toContain("not_found");
  expect(captionsRoute).toContain("missingFilmMessage");
  expect(captionsRoute).toContain("organization_id");
  expect(captionSave).toContain('from("merge_captions")');
  expect(captionSave).not.toMatch(/from\("spoken_lines"\)[\s\S]{0,160}\.update\(/);

  const html = renderToStaticMarkup(
    createElement(MergeExport, {
      episodeId: "11111111-1111-4111-8111-111111111111",
      captions: [
        {
          lineId: "22222222-2222-4222-8222-222222222222",
          shotNumber: 1,
          delivery: "on_camera",
          text: "Wait.",
          placement: "bottom",
        },
      ],
    }),
  );
  expect(html).toContain(addTitleLabel);
  expect(html).toContain(captionsTitle);
  expect(html).toContain("Wait.");
  expect(html).toContain(">top<");
  expect(html).toContain(">middle<");
  expect(html).toContain(">bottom<");
  expect(html.indexOf("data-add-title")).toBeLessThan(html.indexOf("data-shot-grid"));
  expect(html.indexOf("data-captions")).toBeLessThan(html.indexOf("data-shot-grid"));
});
