import { expect, test } from "vitest";
import { styleDevelopCost, pickDraftQuote } from "../../../src/lib/jobs/quote";
import {
  buildStylePicturePrompt,
  buildStylePrompt,
  parseStyleDevelop,
  storeAssetPrompt,
  stylePictureJobs,
} from "../../../src/lib/prompts/build";
import { readReferencePage, unreadReferencePage } from "../../../src/lib/prompts/style-page";

const developed = [
  "Look: A cold blue night.",
  "Description: The frame stays cold. The light is thin. The camera stays wide. Grain covers the dark.",
  "Lens: 35mm",
  "Movement: locked off",
  "Light: thin moonlight",
  "Palette: blue and black",
  "Texture: grain",
  "Never: no neon sign",
  "Prompt: Cold blue night, thin moonlight, wide frame, visible grain.",
].join("\n");

test("a developed text block stores the look line, the description, and the prompt", () => {
  const parsed = parseStyleDevelop(developed);
  expect(parsed?.lookLine).toBe("A cold blue night.");
  expect(parsed?.description).toBe(
    "The frame stays cold. The light is thin. The camera stays wide. Grain covers the dark.",
  );
  expect(parsed?.prompt).toBe("Cold blue night, thin moonlight, wide frame, visible grain.");
  expect(parsed?.rules.never).toBe("no neon sign");

  const pictures = stylePictureJobs(developed, ["style"]);
  expect(pictures.map((picture) => picture.part)).toEqual(["style", "light", "camera"]);
  expect(pictures[0]?.prompt).toContain("A frame of the style only.");
  expect(pictures[0]?.prompt).toContain("Do not reproduce a reference frame.");
  expect(pictures[0]?.prompt).toContain("The owner image for this role is the reference to follow.");
  expect(pictures[1]?.prompt).toContain("A frame of the light only.");
  expect(pictures[1]?.prompt).not.toContain("The owner image for this role is the reference to follow.");
  expect(buildStylePicturePrompt(parsed?.prompt ?? "", "camera", false)).toContain(
    "A frame of the camera only.",
  );

  const stored = storeAssetPrompt(
    parsed?.prompt ?? "",
    "A front-face close-up and three equal-height full-body views.",
  );
  expect(stored?.startsWith(`${parsed?.prompt}\n`)).toBe(true);
  expect(stored).not.toContain("Place:");
  expect(stored).not.toContain("city");
});

test("a failed text apply enqueues no picture", () => {
  const missing = ["Look: A cold blue night.", "Description: The frame stays cold."].join("\n");
  expect(parseStyleDevelop(missing)).toBeNull();
  expect(stylePictureJobs(missing)).toEqual([]);
  expect(stylePictureJobs("Prompt: \nLook: A line.\nDescription: A longer line.")).toEqual([]);
});

test("the develop request reads a confirmed reference and skips a pack", () => {
  const request = buildStylePrompt("A cold night.", [
    {
      kind: "image",
      role: "style",
      take: "the blue cast",
      leave: "the actors",
      rightsConfirmed: true,
    },
    {
      kind: "clip",
      role: "camera",
      take: "a slow push",
      leave: "the logo",
      rightsConfirmed: false,
    },
    {
      kind: "url",
      role: "light",
      take: "the lamp",
      leave: "the title",
      rightsConfirmed: true,
      page: "The link could not be read.",
    },
  ]);

  expect(request).toContain("Develop this visual style.");
  expect(request).toContain("Brief: A cold night.");
  expect(request).toContain("Leave: the actors");
  expect(request).toContain("Page: The link could not be read.");
  expect(request).not.toContain("the logo");
  expect(request).not.toContain("a slow push");
  expect(request).not.toContain("House style");
  expect(request).not.toContain("prompt pack");
  expect(request).not.toContain("style-references");
  expect(request).not.toContain("storage");
});

test("a video page is not downloaded and an unread link still builds", async () => {
  let read = false;
  const unread = await readReferencePage("https://example.com/reel.mp4", async () => {
    return new Response("video-bytes", {
      status: 200,
      headers: { "content-type": "video/mp4" },
    });
  });
  expect(unread).toBe(unreadReferencePage);

  const request = buildStylePrompt("A cold night.", [
    {
      kind: "url",
      role: "light",
      take: "the lamp",
      leave: "the title",
      rightsConfirmed: true,
      page: unread,
    },
  ]);
  expect(request).toContain("Page: The link could not be read.");
  expect(read).toBe(false);

  const page = await readReferencePage("https://example.com/look", async () => {
    read = true;
    return new Response("<html><title>Blue night</title><body>Thin light on stone.</body></html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  });
  expect(read).toBe(true);
  expect(page).toContain("Blue night");
  expect(page).toContain("Thin light on stone.");
});

test("develop quotes one text call and three pictures", () => {
  const catalog = [
    {
      id: "chat-1",
      modality: "chat",
      tier: "draft",
      creditPrice: 2,
      latestAmountUsd: 0.2,
      retiredAt: null,
    },
    {
      id: "image-1",
      modality: "image",
      tier: "draft",
      creditPrice: 4,
      latestAmountUsd: 0.4,
      retiredAt: null,
    },
  ];
  const cost = styleDevelopCost(
    pickDraftQuote([], catalog, "rewrite", "chat"),
    pickDraftQuote([], catalog, "still", "image"),
  );
  expect(cost).toEqual({
    ok: true,
    textCount: 1,
    pictureCount: 3,
    textPrice: 2,
    picturePrice: 4,
    total: 14,
  });
});
