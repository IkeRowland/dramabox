import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AssetProduction } from "../../../src/components/assets/AssetProduction";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";
import {
  assetActionDisabledSuffix,
  assetGroups,
  assetTitle,
  assetToolbar,
  buildPromptLabel,
  buildingPromptStatus,
  makingPictureStatus,
  cardActionDisabledSuffix,
  emptyField,
  generateAssetLabel,
  readyTotalLabel,
  readyTotalText,
  uploadAssetLabel,
} from "../../../src/lib/assets/production";
import { jobStageLabel } from "../../../src/lib/studio/frame";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

vi.mock("../../../src/app/(studio)/episodes/[episodeId]/assets/library-actions", () => ({
  saveLibraryAsset: async () => ({ error: null }),
  saveAssetPrompt: async () => ({ error: null }),
}));

vi.mock("../../../src/app/(studio)/episodes/[episodeId]/assets/sheet-actions", () => ({
  uploadCharacterImage: async () => ({ error: null }),
  approveCharacterSheet: async () => ({ error: null }),
}));

vi.mock("../../../src/app/(studio)/(chrome)/projects/trash-actions", () => ({
  trashAssets: async () => ({ error: null }),
  restoreAssets: async () => ({ error: null }),
  deleteTrashedAssets: async () => ({ error: null }),
  emptyAssetTrash: async () => ({ error: null }),
}));

function buttons(html: string): string[] {
  return html.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
}

function buttonWith(html: string, label: string): string {
  return buttons(html).find((button) => button.includes(`>${label}`) || button.includes(`>${label}<`)) ?? "";
}

test("asset production copy matches the empty studio", () => {
  expect(assetTitle).toBe("Asset production");
  expect(readyTotalLabel).toBe("0/0 ready");
  expect(assetToolbar.map((action) => action.label)).toEqual(["Build all assets", "Re-build all assets"]);
  expect(assetToolbar.filter((action) => action.accent).map((action) => action.label)).toEqual(["Build all assets"]);
  expect(assetGroups.map((group) => group.label)).toEqual(["Characters", "Scenes", "Props"]);
});

test("empty asset production keeps the toolbar, three dashed cards, and the link back", () => {
  const html = renderToStaticMarkup(
    createElement(
      AssetProduction,
      null,
      createElement("a", { href: "/episodes/ep/script" }, stageBlocks.assets.linkLabel),
    ),
  );

  expect(html).toContain(assetTitle);
  expect(html).toContain(readyTotalLabel);
  expect(html).toContain(stageBlocks.assets.linkLabel);
  expect(html).toContain('href="/episodes/ep/script"');
  expect(html).toContain('data-empty-card="characters"');
  expect(html).toContain('data-empty-card="scenes"');
  expect(html).toContain('data-empty-card="props"');
  expect(html).toContain("grid-cols-4");
  expect(html).toContain("border-dashed");
  for (const action of assetToolbar) {
    expect(html).toContain(action.label);
    expect(html).toContain(assetActionDisabledSuffix);
  }
  expect(buttons(html).some((button) => button.includes(">Add"))).toBe(false);
  expect(html).toContain(generateAssetLabel);
  expect(html).toContain(uploadAssetLabel);
  expect(html).toContain(cardActionDisabledSuffix);
  expect(html).toContain(emptyField);
  expect(html).toContain("disabled");
  expect(html).not.toContain(buildPromptLabel);
  expect(html).not.toContain("huobao");
  expect(html).not.toContain("Shot 01");
});

test("a locked asset list shows the linked character and keeps generate closed", () => {
  const reason = "This extraction contradicts Ada: Ada wears a grey coat. The fact was not changed.";
  const html = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-1",
      assets: [
        {
          id: "asset-1",
          kind: "character",
          name: "Lin Xiaoyu",
          facts: {
            role: "protagonist",
            appearance: "A calm face.",
            styling: "A grey coat.",
          },
          prompt: "",
        },
      ],
      contradictions: { character: reason },
    }),
  );

  expect(html).toContain("Lin Xiaoyu");
  expect(html).toContain("protagonist");
  expect(html).toContain(reason);
  expect(html).toContain(readyTotalText(1));
  expect(html).not.toContain("The script is not locked.");
  expect(html).not.toContain('data-empty-card="characters"');
  expect(buttonWith(html, "Build all assets")).not.toContain('aria-disabled="true"');
  expect(buttonWith(html, "Re-build all assets")).not.toContain('aria-disabled="true"');
  expect(buttonWith(html, "Build assets")).not.toContain('aria-disabled="true"');
  expect(html).not.toContain("Re-extract characters");
  expect(html).not.toContain("Batch characters");
  expect(buttonWith(html, "Add")).not.toContain('aria-disabled="true"');
  expect(buttonWith(html, generateAssetLabel)).toContain('aria-disabled="true"');
  expect(buttonWith(html, uploadAssetLabel)).not.toContain('aria-disabled="true"');
  expect(readyTotalText(1)).toBe("0/1 ready");
  expect(jobStageLabel("extract", "character")).toBe("Extract characters");
});

test("an unlocked asset surface keeps extraction closed", () => {
  const html = renderToStaticMarkup(
    createElement(
      AssetProduction,
      { scriptLocked: false },
      createElement("p", null, stageBlocks.assets.reason),
    ),
  );
  expect(html).toContain("The script is not locked.");
  expect(html).not.toContain(buildPromptLabel);
  expect(buttonWith(html, "Build all assets")).toContain('aria-disabled="true"');
  expect(buttonWith(html, "Re-build all assets")).toContain('aria-disabled="true"');
  expect(buttonWith(html, "Build assets")).toContain('aria-disabled="true"');
});

test("a locked card shows the stored prompt and can build one still prompt", () => {
  const asset = {
    id: "asset-1",
    kind: "character" as const,
    name: "Lin Xiaoyu",
    facts: {
      role: "protagonist",
      appearance: "A narrow face.",
      styling: "A grey coat.",
    },
    prompt: "Ink wash. A front-face close-up.",
  };
  const html = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-1",
      assets: [asset],
    }),
  );

  expect(html).toContain("Ink wash. A front-face close-up.");
  expect(html).toContain(buildPromptLabel);
  expect(html).not.toContain('data-open-blank="hair"');
  expect(buttonWith(html, buildPromptLabel)).not.toContain('aria-disabled="true"');
  expect(buttonWith(html, generateAssetLabel)).not.toContain('aria-disabled="true"');
  expect(buttonWith(html, uploadAssetLabel)).not.toContain('aria-disabled="true"');
  expect(html).not.toContain("The script is not locked.");
  expect(jobStageLabel("prompt")).toBe("Still prompt");

  const building = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-1",
      assets: [asset],
      openPromptIds: ["asset-1"],
    }),
  );
  expect(building).toContain(buildingPromptStatus);
  expect(buildingPromptStatus).toBe("Building the still prompt.");
  expect(makingPictureStatus).toBe("Making the picture.");
  expect(buttonWith(building, buildPromptLabel)).toContain('aria-disabled="true"');

  const withBlank = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-1",
      assets: [asset],
      openBlanks: [{ id: "blank-1", assetId: "asset-1", field: "hair" }],
    }),
  );
  const appearanceAt = withBlank.indexOf("A narrow face.");
  const blankAt = withBlank.indexOf('data-open-blank="hair"');
  expect(appearanceAt).toBeGreaterThan(-1);
  expect(blankAt).toBeGreaterThan(appearanceAt);
  expect(withBlank).toContain("What is their hair like?");
  expect(withBlank).toContain("data-character-speech");
  expect(withBlank).toContain("How they talk");
  expect(withBlank).toContain("A line they would say");
  expect(withBlank).toContain("Picture and voice");
  expect(withBlank.indexOf("data-character-speech")).toBeGreaterThan(withBlank.indexOf('data-open-blank="hair"'));
});

test("a scene card does not show a speech note", () => {
  const html = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-1",
      assets: [
        {
          id: "scene-1",
          kind: "scene",
          name: "Room · Dusk",
          facts: { location: "Room", time: "Dusk", description: "An empty room.", lighting: "Low" },
          prompt: "",
        },
      ],
    }),
  );
  expect(html).not.toContain("data-character-speech");
  expect(html).not.toContain("How they talk");
});

test("asset routes paint the groups and do not start extraction", () => {
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/page.tsx", "utf8");
  const surface = readFileSync("src/components/assets/AssetProduction.tsx", "utf8");
  const copy = readFileSync("src/lib/assets/production.ts", "utf8");

  expect(page).toContain("AssetProduction");
  expect(page).toContain("BlockedRow");
  expect(page).toContain("isStageBlocked");
  expect(page).toContain("StudioShell");
  expect(page).toContain('stagePath="/assets"');

  for (const source of [page, surface, copy]) {
    expect(source).not.toContain("huobao");
    expect(source).not.toContain("muapi");
    expect(source).not.toContain("ffmpeg");
    expect(source).not.toContain("modal");
    expect(source).not.toContain(".insert(");
    expect(source).not.toContain(".update(");
    expect(source).not.toContain("enqueue");
  }
});
