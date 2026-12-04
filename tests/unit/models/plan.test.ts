import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { customerCredits } from "../../../src/lib/billing/markup";
import {
  listedCost,
  planCoversEveryTask,
  productionPlan,
  slotEndpoint,
  slotQuote,
} from "../../../src/lib/models/plan";

describe("production plan", () => {
  test("assigns every task and tier once", () => {
    expect(planCoversEveryTask()).toBe(true);
  });

  test("keeps drafts on Grok and approved work on MuAPI", () => {
    const draftRewrite = productionPlan.find((slot) => slot.slot === "grok-rewrite");
    const approvedSheet = productionPlan.find((slot) => slot.slot === "muapi-image");
    const finalShot = productionPlan.find((slot) => slot.slot === "muapi-video");
    const performed = productionPlan.find((slot) => slot.slot === "muapi-voice");
    const speech = productionPlan.find((slot) => slot.slot === "grok-voice");

    expect(draftRewrite).toMatchObject({ providerId: "grok", modelSlug: "grok-4.7", tier: "draft" });
    expect(approvedSheet).toMatchObject({
      providerId: "muapi",
      modelSlug: "bytedance-seedream-5.0-pro",
      tier: "final",
    });
    expect(finalShot?.modelSlug).toBe("seedance-2.5-image-to-video");
    expect(performed?.modelSlug).toBe("elevenlabs-v4");
    expect(speech).toMatchObject({ providerId: "grok", modelSlug: "grok-tts", stages: ["voice"] });
    expect(productionPlan.some((slot) => slot.modality === "lipsync")).toBe(false);
    expect(slotEndpoint(speech!, "https://api.x.ai/v1")).toBe("https://api.x.ai/v1/tts");
    expect(slotEndpoint(draftRewrite!, "https://api.x.ai/v1")).toBe("https://api.x.ai/v1/responses");
    expect(slotEndpoint(approvedSheet!, "https://api.muapi.ai")).toBe("/api/v1/bytedance-seedream-5.0-pro");
  });

  test("prices Grok from the published rate and MuAPI from an exact catalog match", () => {
    const image = productionPlan.find((slot) => slot.slot === "grok-image")!;
    expect(slotQuote(image, 9)).toEqual({ usd: 0.04, unit: "one 1K low image" });
    expect(customerCredits(0.045, 50)).toBe(6.75);
    expect(
      listedCost(
        [
          { id: "bytedance-seedream-5.0-pro-edit", costUsd: 0.045 },
          { id: "bytedance-seedream-5.0-pro", costUsd: 0.045 },
        ],
        "bytedance-seedream-5.0-pro",
      ),
    ).toBe(0.045);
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
    expect(plan).toContain("Final rewrites");
    expect(plan).toContain("Draft lines");
    expect(plan).not.toContain("sync-lipsync");
    expect(plan).not.toContain("/lipsync");
    expect(plan).not.toContain("Lip-sync onto the approved line");
  });
});
