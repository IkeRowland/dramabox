import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));

import { StudioTopBar } from "../../../src/components/studio/StudioTopBar";
import { grokImageModel, grokTextModel, grokVideoModel } from "../../../src/lib/grok/client";
import {
  grokImageModelLabel,
  grokTextModelLabel,
  grokVideoModelLabel,
} from "../../../src/lib/jobs/generation-gate";
import { inspectorFooter, videoModelLabel } from "../../../src/lib/shots/production";

function bar(): string {
  return renderToStaticMarkup(
    createElement(StudioTopBar, {
      projectId: "project-1",
      episodeId: "episode-1",
      title: "Pilot",
      episodeLabel: "Episode 1",
      phase: "Script",
      countLine: "0 shots",
      resolution: "720p",
      jobs: [],
      jobsLoadFailed: false,
      planLabel: "Monthly",
      grokKeySaved: true,
      grokBalanceUsd: 4.5,
    }),
  );
}

test("the top bar shows the three fixed Grok labels and does not open a tier menu", () => {
  const html = bar();
  const textAt = html.indexOf(grokTextModelLabel);
  const imageAt = html.indexOf(grokImageModelLabel);
  const videoAt = html.indexOf(grokVideoModelLabel);
  expect(grokTextModelLabel).toBe("Grok 4.7");
  expect(grokImageModelLabel).toBe("Grok Imagine Image 2.0");
  expect(grokVideoModelLabel).toBe("Grok Imagine Video 1.5");
  expect(videoModelLabel).toBe(grokVideoModelLabel);
  expect(textAt).toBeGreaterThan(-1);
  expect(imageAt).toBeGreaterThan(textAt);
  expect(videoAt).toBeGreaterThan(imageAt);
  expect(html).toContain(">Text<");
  expect(html).toContain(">Image<");
  expect(html).toContain(">Video<");
  expect(html).not.toContain('role="menu"');
  expect(html).not.toContain("aria-haspopup");
  expect(html).not.toContain("Not chosen");
  expect(html).not.toContain("Draft");
  expect(html).not.toContain("Final");
  expect(html).not.toContain("unpriced");

  expect(inspectorFooter("720p")).toBe(`${grokVideoModelLabel} · 720p`);
  expect(inspectorFooter("720p")).not.toContain("Not chosen");
});

test("generation keeps the fixed Grok ids and settings has no price or key editor", () => {
  expect(grokTextModel).toBe("grok-4.7");
  expect(grokImageModel).toBe("grok-imagine-image-2.0");
  expect(grokVideoModel).toBe("grok-imagine-video-1.5");

  const client = readFileSync("src/lib/grok/client.ts", "utf8");
  const submit = readFileSync("src/lib/jobs/spawn-submit.ts", "utf8");
  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  const barSource = readFileSync("src/components/studio/StudioTopBar.tsx", "utf8");
  const settings = readFileSync("src/app/(studio)/(chrome)/settings/page.tsx", "utf8");

  expect(client).toContain("export function patchFromGrok");
  expect(submit).toContain("patchFromGrok");
  expect(submit).toContain("grokTextModel");
  expect(submit).toContain("grokImageModel");
  expect(submit).toContain("grokVideoModel");
  expect(submit).not.toContain("credit_price");
  expect(submit).not.toContain("amount_usd");

  expect(shell).not.toContain("model_catalog");
  expect(shell).not.toContain("task_routes");
  expect(barSource).not.toContain("model_catalog");
  expect(barSource).not.toContain("aria-haspopup");
  expect(barSource).toContain("grokTextModelLabel");
  expect(barSource).toContain("grokImageModelLabel");
  expect(barSource).toContain("videoModelLabel");

  expect(settings).not.toMatch(/<input/i);
  expect(settings).not.toContain("amount_usd");
  expect(settings).not.toContain("baseUrl");
  expect(settings).not.toContain("base_url");
  expect(settings).not.toContain("model_id");
  expect(settings).not.toContain("credit_price");
  expect(settings).not.toContain("secret");
  expect(settings).not.toContain('type="password"');
  expect(settings).not.toContain("apiKey");
});
