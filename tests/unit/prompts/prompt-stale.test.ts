import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AssetProduction } from "../../../src/components/assets/AssetProduction";
import {
  missingFragmentMessage,
  promptAfterEdit,
  promptAfterFactChange,
  shownStoredPrompt,
} from "../../../src/lib/assets/prompt-stale";
import { generateAssetLabel, outOfDatePrompt, uploadAssetLabel } from "../../../src/lib/assets/production";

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

const fragment = "Ink wash";
const passage = "grey coat, side light";

test("a fact change clears the prompt and an edited prompt keeps the fragment once", () => {
  expect(promptAfterFactChange({ styling: "A grey coat." }, { styling: "A blue coat." })).toEqual({
    prompt: "",
    promptStale: true,
  });
  expect(promptAfterFactChange({ styling: "A grey coat." }, { styling: "A grey coat." })).toBeNull();

  const edited = promptAfterEdit(fragment, passage);
  expect(edited).toEqual({ prompt: `${fragment}\n${passage}`, promptStale: false });
  if ("error" in edited) return;

  const again = promptAfterEdit(fragment, edited.prompt);
  expect(again).toEqual({ prompt: edited.prompt, promptStale: false });
  if ("error" in again) return;
  expect(again.prompt).not.toContain(`${fragment}\n${fragment}`);
  expect(again.prompt.startsWith(`${fragment}\n${fragment}`)).toBe(false);

  expect(promptAfterEdit("  ", passage)).toEqual({ error: missingFragmentMessage });
  expect(
    promptAfterFactChange({ styling: passage }, { styling: "navy coat" }),
  ).toEqual({ prompt: "", promptStale: true });

  expect(shownStoredPrompt(edited.prompt, false)).toBe(edited.prompt);
  expect(shownStoredPrompt(edited.prompt, true)).toBe(outOfDatePrompt);
  expect(shownStoredPrompt("  ", false)).toBe("—");
});

test("a stale card says the prompt is out of date and Generate stays disabled", () => {
  const stored = `${fragment}\n${passage}`;
  const html = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-1",
      assets: [
        {
          id: "asset-1",
          kind: "character" as const,
          name: "Ada",
          facts: { role: "protagonist", appearance: "A calm face.", styling: "A grey coat." },
          prompt: stored,
          promptStale: true,
        },
      ],
    }),
  );

  expect(html).toContain(outOfDatePrompt);
  expect(html).not.toContain(stored);
  const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
  for (const button of buttons.filter((item) => item.includes(`>${generateAssetLabel}`))) {
    expect(button).toContain('aria-disabled="true"');
  }
  const uploads = buttons.filter((item) => item.includes(`>${uploadAssetLabel}`));
  expect(uploads.some((item) => !item.includes('aria-disabled="true"'))).toBe(true);
  for (const button of uploads.filter((item) => item.includes("for Scenes") || item.includes("for Props"))) {
    expect(button).toContain('aria-disabled="true"');
  }
  expect(buttons.some((item) => item.includes(`>${generateAssetLabel}`) && !item.includes('aria-disabled="true"'))).toBe(
    false,
  );

  const card = readFileSync("src/components/assets/AssetProduction.tsx", "utf8");
  expect(card).not.toContain("storeAssetPrompt");
  const action = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/library-actions.ts", "utf8");
  expect(action).toContain(
    "A later image job reads assets.prompt and must not rebuild it from facts while prompt_stale is false.",
  );
  expect(action).not.toContain("grokText");
  expect(action).not.toContain("ledger_hold");
  const sql = readFileSync("supabase/migrations/20261205020000_asset_prompt_stale.sql", "utf8");
  expect(sql).toContain("facts_changed");
  expect(sql).toContain("prompt_stale = false");
  expect(sql).not.toContain("insert into public.jobs");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).not.toContain("credit_charge");
});
