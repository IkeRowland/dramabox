import { describe, expect, it } from "vitest";
import { projectScriptJobIsStale, projectScriptStaleMs } from "../../../src/lib/script/project-script-job";

describe("project script job stale", () => {
  it("treats a rewrite that never updated as stale", () => {
    const updated = "2026-12-06T07:18:50.936Z";
    const now = Date.parse(updated) + projectScriptStaleMs;
    expect(projectScriptJobIsStale(updated, now)).toBe(true);
  });

  it("leaves a rewrite that is still inside the Grok timeout", () => {
    const now = Date.parse("2026-12-06T07:20:00.000Z");
    const updated = new Date(now - projectScriptStaleMs + 1_000).toISOString();
    expect(projectScriptJobIsStale(updated, now)).toBe(false);
  });

  it("treats a missing timestamp as stale", () => {
    expect(projectScriptJobIsStale("", Date.now())).toBe(true);
  });
});
