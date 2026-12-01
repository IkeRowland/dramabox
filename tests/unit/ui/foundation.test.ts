import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { statusChipLabels } from "../../../src/components/ui/status-chip-label";

const tokens = [
  "#0b0f16",
  "#f7f8fa",
  "#131a24",
  "#ffffff",
  "#0e141d",
  "#fafbfc",
  "#182230",
  "#f1f3f6",
  "#1f2a38",
  "#e7e9ee",
  "#d6dae1",
  "#f1f5f9",
  "#17181a",
  "#5c6370",
  "#8b94a3",
  "#9aa1ad",
  "#ffb076",
  "#ea580c",
  "#f97316",
  "#4ade80",
  "#16a34a",
  "#fbbf24",
  "#d97706",
  "#f87171",
  "#dc2626",
  "#0b0d10",
];

function walk(dir: string, hits: string[]) {
  for (const name of readdirSync(dir)) {
    const filePath = join(dir, name);
    if (statSync(filePath).isDirectory()) {
      walk(filePath, hits);
      continue;
    }
    if (!/\.(tsx?|css|js|mjs)$/.test(name)) continue;
    const text = readFileSync(filePath, "utf8");
    if (text.includes("huobao-drama") || text.includes("studio.css")) {
      hits.push(filePath);
    }
  }
}

test("status chips include their words", () => {
  expect(Object.values(statusChipLabels)).toEqual([
    "Not started",
    "In progress",
    "Completed",
    "Pending",
    "Generating",
    "Ready",
    "Failed",
    "Blocked",
  ]);
});

test("globals.css maps the studio tokens", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  for (const token of tokens) {
    expect(css).toContain(token);
  }
  expect(css).toContain("-apple-system, BlinkMacSystemFont, \"Segoe UI\", Helvetica, Arial, sans-serif");
  expect(css).toContain("font-size: 14px");
  expect(css).toContain("--radius-pill: 999px");
  expect(css).toContain("--color-canvas: var(--base)");
  expect(css).not.toContain("--color-base:");
  expect(css).not.toContain("huobao");
});

test("src does not import the reference studio", () => {
  const hits: string[] = [];
  walk("src", hits);
  expect(hits).toEqual([]);
});

test("the header theme control keeps light, dark, and system", () => {
  const themeControl = readFileSync("src/components/studio/ThemeControl.tsx", "utf8");
  const header = readFileSync("src/components/studio/GlobalHeader.tsx", "utf8");
  const nav = readFileSync("src/components/studio/HeaderNav.tsx", "utf8");
  const actions = readFileSync("src/app/(studio)/(chrome)/settings/actions.ts", "utf8");

  expect(themeControl).toContain('aria-label="Theme"');
  expect(themeControl).toContain('value: "light"');
  expect(themeControl).toContain('value: "dark"');
  expect(themeControl).toContain('value: "system"');
  expect(header).toContain('aria-label="English"');
  expect(header).toMatch(/aria-label="English"[\s\S]*\bEN\b/);
  expect(header).toContain("DramaBoxMark");
  expect(nav).toContain("Projects");
  expect(nav).toContain("Settings");
  expect(actions).toContain('z.enum(["light", "dark", "system"])');
  expect(actions).toContain('supabase.rpc("set_member_theme"');
  expect(themeControl).not.toContain("huobao");
  expect(header).not.toContain("<select");

  const studioLayout = readFileSync("src/app/(studio)/layout.tsx", "utf8");
  const chromeLayout = readFileSync("src/app/(studio)/(chrome)/layout.tsx", "utf8");
  expect(studioLayout).not.toContain("GlobalHeader");
  expect(chromeLayout).toContain("GlobalHeader");
  expect(chromeLayout).toContain("setMemberTheme");
});
