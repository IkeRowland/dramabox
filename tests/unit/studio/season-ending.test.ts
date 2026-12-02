import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SeasonEnding } from "../../../src/components/studio/SeasonEnding";
import { isLastEpisode } from "../../../src/lib/studio/frame";

const episodeId = "22222222-2222-4222-8222-222222222222";

test("only the greatest position is the last episode", () => {
  expect(isLastEpisode(2, 2)).toBe(true);
  expect(isLastEpisode(1, 2)).toBe(false);
  expect(isLastEpisode(1, null)).toBe(false);
});

test("the last episode paints the season ending", () => {
  const html = renderToStaticMarkup(
    createElement(SeasonEnding, { episodeId, boundary: "The reunion" }),
  );
  expect(html).toContain("Season ending");
  expect(html).toContain("The reunion");
  expect(html).toContain("Saved");
});

test("an empty season ending says none is stored yet", () => {
  const html = renderToStaticMarkup(createElement(SeasonEnding, { episodeId, boundary: "" }));
  expect(html).toContain("Season ending");
  expect(html).toContain("No season ending yet.");
  expect(html).toContain("Saved");
});

test("the ending sits in the shell and stays out of the top bar", () => {
  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  const bar = readFileSync("src/components/studio/StudioTopBar.tsx", "utf8");
  expect(shell).toContain("SeasonEnding");
  expect(shell).not.toContain('from("assets")');
  expect(shell).not.toContain('from("episode_assets")');
  expect(shell).not.toContain("huobao");
  expect(bar).not.toContain("Season ending");
});
