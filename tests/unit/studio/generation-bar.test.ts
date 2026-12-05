import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));
import { StudioTopBar } from "../../../src/components/studio/StudioTopBar";
import { grokKeySettingsHref, planSettingsHref } from "../../../src/lib/jobs/generation-gate";

const models = {
  text: { draft: null, final: null },
  image: { draft: null, final: null },
  video: { draft: null, final: null },
};

function bar(
  planLabel: "Monthly" | "Annual" | "No plan",
  grokKeySaved: boolean,
  grokBalanceUsd: number | null = grokKeySaved ? 4.5 : null,
): string {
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
      models,
      planLabel,
      grokKeySaved,
      grokBalanceUsd,
    }),
  );
}

test("the top bar names the plan and the Grok account balance", () => {
  const missing = bar("No plan", false);
  expect(missing).toContain("No plan");
  expect(missing).toContain(`href="${planSettingsHref}"`);
  expect(missing).toContain("Add a Grok key");
  expect(missing).toContain(`href="${grokKeySettingsHref}"`);
  expect(missing).not.toContain("Grok key saved");
  expect(missing).not.toContain("Grok Bal:");
  expect(missing).not.toMatch(/credit/i);

  const monthly = bar("Monthly", true);
  expect(monthly).toContain("Monthly");
  expect(monthly).toContain("Grok Bal: $4.50");
  expect(monthly).not.toContain("Grok key saved");
  expect(monthly).not.toContain("No plan");
  expect(monthly).not.toContain("Add a Grok key");
  expect(monthly).not.toMatch(/credit/i);

  const unknown = bar("Monthly", true, null);
  expect(unknown).toContain("Grok Bal: —");

  const annual = bar("Annual", true);
  expect(annual).toContain("Annual");
  expect(annual).toContain("Grok Bal: $4.50");
  expect(annual).not.toMatch(/credit/i);
});

test("the shell reads the subscription and the Grok key suffix", () => {
  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  const barSource = readFileSync("src/components/studio/StudioTopBar.tsx", "utf8");
  const key = readFileSync("src/lib/organizations/grok-key.ts", "utf8");
  expect(shell).toContain("readOwnSubscription");
  expect(shell).toContain("readOrganizationGrokKeyStatus");
  expect(shell).toContain("planLabel");
  expect(shell).toContain("grokKeySaved");
  expect(shell).toContain("readOrganizationGrokBalance");
  expect(shell).toContain("grokBalanceUsd");
  expect(shell).not.toContain("creditLine");
  expect(shell).not.toContain("ledger_entries");
  expect(key).toContain("secret_suffix");
  expect(barSource).not.toMatch(/credit/i);
  expect(barSource).not.toContain("apiKey");
  const live = readFileSync("src/components/studio/GrokBalanceLabel.tsx", "utf8");
  const route = readFileSync("src/app/api/grok/balance/route.ts", "utf8");
  expect(live).toContain("/api/grok/balance");
  expect(live).toContain("grokBalancePollMs");
  expect(live).toContain("no-store");
  expect(route).toContain("readOrganizationGrokBalance");
  expect(route).toContain("no-store");
  expect(route).not.toContain("secret");
});

test("project, script, and asset pages render without a Grok key and do not call xAI", () => {
  const pages = [
    "src/app/(studio)/(chrome)/projects/[projectId]/page.tsx",
    "src/app/(studio)/episodes/[episodeId]/script/page.tsx",
    "src/app/(studio)/episodes/[episodeId]/assets/page.tsx",
    "src/app/(studio)/episodes/[episodeId]/shots/page.tsx",
  ];
  for (const file of pages) {
    const source = readFileSync(file, "utf8");
    expect(source).not.toContain("api.x.ai");
    expect(source).not.toContain("assertGenerationAllowed");
    expect(source).not.toContain("openOrganizationGrokKey");
    expect(source).not.toContain("XAI_MODELS_URL");
  }
});
