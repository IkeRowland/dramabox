import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { planCoversEveryTask, productionPlan, slotEndpoint, slotQuote } from "../../../src/lib/models/plan";

describe("production plan", () => {
  test("assigns every stage to Grok once", () => {
    expect(planCoversEveryTask()).toBe(true);
    expect(productionPlan.every((slot) => slot.providerId === "grok")).toBe(true);
    expect(productionPlan.some((slot) => slot.tier === "final")).toBe(false);
    expect(productionPlan.some((slot) => slot.modality === "lipsync")).toBe(false);
  });

  test("names the Grok model for each stage", () => {
    const rewrite = productionPlan.find((slot) => slot.slot === "grok-rewrite");
    const image = productionPlan.find((slot) => slot.slot === "grok-image");
    const video = productionPlan.find((slot) => slot.slot === "grok-video");
    const speech = productionPlan.find((slot) => slot.slot === "grok-voice");

    expect(rewrite).toMatchObject({
      providerId: "grok",
      modelSlug: "grok-4.7",
      tier: "draft",
      stages: ["rewrite"],
    });
    expect(image).toMatchObject({
      providerId: "grok",
      modelSlug: "grok-imagine-image-2.0",
      stages: ["extract", "sheet", "still"],
    });
    expect(video).toMatchObject({
      providerId: "grok",
      modelSlug: "grok-imagine-video-1.5",
      stages: ["motion", "video"],
    });
    expect(speech).toMatchObject({ providerId: "grok", modelSlug: "grok-tts", stages: ["voice"] });
    expect(slotEndpoint(speech!, "https://api.x.ai/v1")).toBe("https://api.x.ai/v1/tts");
    expect(slotEndpoint(rewrite!, "https://api.x.ai/v1")).toBe("https://api.x.ai/v1/responses");
    expect(slotEndpoint(image!, "https://api.x.ai/v1")).toBe("https://api.x.ai/v1/images/generations");
    expect(slotEndpoint(video!, "https://api.x.ai/v1")).toBe("https://api.x.ai/v1/videos/generations");
    expect(slotQuote(image!, 9)).toEqual({ usd: 0.04, unit: "one 1K low image" });
  });

  test("the models screen does not ask for a provider key or a price", () => {
    const page = readFileSync("src/app/(admin)/admin/models/page.tsx", "utf8");
    expect(page).toContain("own Grok key");
    expect(page).not.toContain("Markup");
    expect(page).not.toContain("MuAPI");
    expect(page).not.toContain("Gemini");
    expect(page).not.toContain("OpenAI");
    expect(page).not.toContain("Fal");
    expect(page).not.toContain("Credit price");
    expect(page).not.toContain("modality");
    expect(page).not.toMatch(/<form/i);
    expect(page).not.toMatch(/api[_-]?key/i);
    const plan = readFileSync("src/lib/models/plan.ts", "utf8");
    expect(plan).toContain("Draft lines");
    expect(plan).not.toContain("Final rewrites");
    expect(plan).not.toContain("MuAPI");
    expect(plan).not.toContain("sync-lipsync");
    expect(plan).not.toContain("/lipsync");
    expect(plan).not.toContain("Lip-sync onto the approved line");
  });
});
