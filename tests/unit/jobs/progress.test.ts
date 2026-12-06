import { describe, expect, it } from "vitest";
import { expectedGenerationMs, generationWait } from "../../../src/lib/jobs/progress";

describe("generation wait", () => {
  const started = "2026-12-06T07:00:00.000Z";
  const startMs = Date.parse(started);

  it("starts at the full wait for a rewrite", () => {
    const wait = generationWait({
      startedAt: started,
      nowMs: startMs,
      expectedMs: expectedGenerationMs("rewrite"),
    });
    expect(wait.percent).toBe(0);
    expect(wait.remainingLabel).toBe("About 12 minutes left");
  });

  it("moves halfway through a picture", () => {
    const expected = expectedGenerationMs("still");
    const wait = generationWait({
      startedAt: started,
      nowMs: startMs + expected / 2,
      expectedMs: expected,
    });
    expect(wait.percent).toBe(50);
    expect(wait.remainingLabel).toBe("About 45 seconds left");
  });

  it("counts finished episodes and the one in progress", () => {
    const episodeMs = expectedGenerationMs("rewrite");
    const wait = generationWait({
      startedAt: started,
      nowMs: startMs + episodeMs + 30_000,
      expectedMs: episodeMs * 2,
      completed: 1,
      total: 2,
    });
    expect(wait.percent).toBe(52);
    expect(wait.remainingLabel).toBe("About 11 minutes 30 seconds left");
  });

  it("says it is finishing when the first episode runs past the whole estimate", () => {
    const episodeMs = expectedGenerationMs("rewrite");
    const wait = generationWait({
      startedAt: started,
      nowMs: startMs + episodeMs * 2 + 5_000,
      expectedMs: episodeMs * 2,
      completed: 0,
      total: 2,
    });
    expect(wait.percent).toBe(95);
    expect(wait.remainingLabel).toBe("Finishing up");
  });
  it("says it is finishing once the estimate has passed", () => {
    const wait = generationWait({
      startedAt: started,
      nowMs: startMs + expectedGenerationMs("extract") + 5_000,
      expectedMs: expectedGenerationMs("extract"),
    });
    expect(wait.percent).toBe(95);
    expect(wait.remainingLabel).toBe("Finishing up");
  });
});
