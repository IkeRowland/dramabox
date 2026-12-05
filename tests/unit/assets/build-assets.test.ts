import { expect, test, vi } from "vitest";
import { buildAssetsPrompt } from "../../../src/lib/assets/build-assets-prompt";
import {
  parseBuildAssetsBody,
  runBuildAssets,
  type BuildAssetRecord,
} from "../../../src/lib/assets/build-assets";
import { parseBuildAssets } from "../../../src/lib/assets/extract-bind";
import { scriptGrokTimeoutMs } from "../../../src/lib/grok/client";
import { cardNextStep } from "../../../src/lib/assets/production";

const fragment = "Soft ink and even light.";
const appearance = "A young woman with a calm face and a straight posture.";
const speechNote = "She speaks at a slow pace, with warmth, and favors short words.";
const sample = "I am staying.";
const sheet =
  "A front-face close-up of head and shoulders on the left and three full-body views on the right.";

function characterBlock(next: { appearance?: string; sample?: string; prompt?: string }): string {
  return [
    "Character: Ada",
    "Role: protagonist",
    `Appearance: ${next.appearance ?? appearance}`,
    "Styling: A grey coat.",
    `Speech: ${speechNote}`,
    `Sample: ${next.sample ?? sample}`,
    `Prompt: ${next.prompt ?? sheet}`,
    "",
    "Prop: Cup",
    "Type: vessel",
    "Description: A small ceramic cup.",
    "Rank: 1",
    "Prompt: A ceramic cup on a white background.",
  ].join("\n");
}

const scene: BuildAssetRecord = {
  id: "room",
  kind: "scene",
  name: "Room · Dusk",
  facts: { location: "Room", time: "Dusk", description: "An empty room.", lighting: "Low" },
  prompt: "Keep this scene.",
  promptStale: false,
  speechNote: "",
  speechSample: "",
  files: [{ id: "room-still", role: "still", approved: true }],
};

const lantern: BuildAssetRecord = {
  id: "lantern",
  kind: "prop",
  name: "Lantern",
  facts: { type: "light", description: "A brass lantern.", rank: "1" },
  prompt: "A brass lantern.",
  promptStale: false,
  speechNote: "",
  speechSample: "",
  files: [{ id: "lantern-still", role: "still", approved: true }],
};

function grokFetch(text: string, urls: string[]): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/images/")) throw new Error("build must not generate an image");
    const body = JSON.parse(String(init?.body)) as { model?: string; input?: string };
    expect(body.model).toBe("grok-4.7");
    expect(body.input).toContain("How they talk is one sentence about pace, warmth, and the words they favor.");
    return new Response(JSON.stringify({ output: [{ content: text }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

test("a faked build stores one character and does not call the image route", async () => {
  const urls: string[] = [];
  const timeouts: number[] = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
    timeouts.push(ms);
    return timeout(ms);
  });
  const first = await runBuildAssets(
    {
      script: "Ada: I am staying.",
      kinds: ["character", "scene", "prop"],
      existing: [scene, lantern],
      rebuild: false,
      fragment,
      secret: "test-secret",
    },
    { fetchImpl: grokFetch(characterBlock({}), urls) },
  );
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  const ada = first.result.assets.find((asset) => asset.name === "Ada");
  expect(ada?.facts.appearance).toBe(appearance);
  expect(ada?.speechNote).toBe(speechNote);
  expect(ada?.speechSample).toBe(sample);
  expect(ada?.prompt).toContain("close-up");
  expect(ada?.prompt).toContain("three full-body views");
  expect(ada?.prompt.startsWith(fragment)).toBe(true);
  expect(ada?.promptStale).toBe(false);
  expect(first.result.assets.find((asset) => asset.name === "Cup")).toBeUndefined();
  expect(first.result.assets.find((asset) => asset.id === "lantern")?.prompt).toBe("A brass lantern.");
  expect(first.result.assets.find((asset) => asset.id === "room")?.prompt).toBe("Keep this scene.");
  expect(urls.every((url) => !url.includes("/images/"))).toBe(true);
  expect(urls).toEqual(["https://api.x.ai/v1/responses"]);
  expect(timeouts).toContain(scriptGrokTimeoutMs);

  const kept = await runBuildAssets(
    {
      script: "Ada: I am staying.",
      kinds: ["character"],
      existing: first.result.assets,
      rebuild: false,
      fragment,
      secret: "test-secret",
    },
    {
      fetchImpl: grokFetch(
        characterBlock({
          appearance: "An older woman with a lined face.",
          sample: "Come in.",
          prompt: `${sheet} She wears the grey coat.`,
        }),
        urls,
      ),
    },
  );
  expect(kept.ok).toBe(true);
  if (!kept.ok) return;
  const stillAda = kept.result.assets.find((asset) => asset.name === "Ada");
  expect(stillAda?.speechSample).toBe(sample);
  expect(stillAda?.facts.appearance).toBe(appearance);
  expect(stillAda?.promptStale).toBe(false);
  expect(kept.result.assets.find((asset) => asset.id === "room")?.facts.description).toBe("An empty room.");

  const withFiles: BuildAssetRecord[] = kept.result.assets.map((asset) =>
    asset.name === "Ada"
      ? {
          ...asset,
          files: [
            { id: "still-1", role: "still", approved: true },
            { id: "front-1", role: "front", approved: true },
          ],
        }
      : asset,
  );
  const rebuilt = await runBuildAssets(
    {
      script: "Ada: Come in.",
      kinds: ["character", "scene", "prop"],
      existing: withFiles,
      rebuild: true,
      fragment,
      secret: "test-secret",
    },
    {
      fetchImpl: grokFetch(
        characterBlock({
          appearance: "An older woman with a lined face.",
          sample: "Come in.",
          prompt: `${sheet} She wears the grey coat.`,
        }),
        urls,
      ),
    },
  );
  spy.mockRestore();
  expect(rebuilt.ok).toBe(true);
  if (!rebuilt.ok) return;
  const replaced = rebuilt.result.assets.find((asset) => asset.name === "Ada");
  expect(replaced?.speechSample).toBe("Come in.");
  expect(replaced?.facts.appearance).toBe("An older woman with a lined face.");
  expect(replaced?.promptStale).toBe(true);
  expect(replaced?.prompt).toContain("grey coat");
  expect(replaced?.files?.find((file) => file.id === "still-1")?.approved).toBe(false);
  expect(replaced?.files?.find((file) => file.id === "front-1")?.approved).toBe(true);
  expect(rebuilt.result.unapproveStillIds).toEqual(["still-1"]);
  expect(rebuilt.result.assets.find((asset) => asset.id === "lantern")?.files?.[0]?.approved).toBe(true);
  expect(rebuilt.result.assets.find((asset) => asset.id === "room")?.prompt).toBe("Keep this scene.");
  expect(urls.some((url) => url.includes("/images/"))).toBe(false);
});

test("the build prompt names the picture rules and a cup is not a prop", () => {
  const prompt = buildAssetsPrompt("Ada stays.", ["character", "scene", "prop"], ["Ada"]);
  expect(prompt).toContain("How they talk is one sentence about pace, warmth, and the words they favor.");
  expect(prompt).toContain(
    "A line they would say is one sentence in that voice. Use a line from the script when they speak. Do not add a plot event.",
  );
  expect(prompt).toContain("The picture prompt is the passage only. Do not put the visual style in it.");
  expect(prompt).toContain(
    "Do not describe a second person on a character sheet. A scene prompt ends by stating the scene is empty. A prop prompt states a white background.",
  );
  expect(prompt).toContain("A cup, a phone, furniture, and clothing are not props.");
  expect(prompt).toContain("Zero props is a valid result.");
  expect(prompt).toContain("front-face close-up of head and shoulders on the left");
  expect(prompt).toContain("three equal-height full-body views on the right");

  const parsed = parseBuildAssets(
    ["Prop: Cup", "Type: vessel", "Description: A small ceramic cup.", "Rank: 1", "Prompt: A cup on white."].join("\n"),
    ["prop"],
  );
  expect(parsed).toEqual([]);
  expect(
    cardNextStep({ prompt: "A front-face close-up.", blankCount: 0, ready: false }),
  ).toBe("Next: click Generate to make the picture.");
});

test("the build body is strict and rebuild defaults to false", () => {
  const episodeId = "11111111-1111-4111-8111-111111111111";
  expect(parseBuildAssetsBody({ confirm: true, episodeId, kinds: ["scene"] })).toEqual({
    ok: true,
    episodeId,
    kinds: ["scene"],
    rebuild: false,
  });
  expect(parseBuildAssetsBody({ confirm: true, episodeId, kinds: ["character"], rebuild: true, image: true })).toEqual({
    ok: false,
  });
  expect(parseBuildAssetsBody({ confirm: true, episodeId, kinds: [] })).toEqual({ ok: false });
  expect(parseBuildAssetsBody({ confirm: true, episodeId, kinds: ["character", "character"] })).toEqual({ ok: false });
});
