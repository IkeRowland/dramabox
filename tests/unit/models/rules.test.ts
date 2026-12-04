import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { quoteChatDraft } from "../../../src/lib/jobs/quote";
import { selectChatDraft, type ChatListItem } from "../../../src/lib/jobs/catalog";
import {
  acceptsLiveCreditPrice,
  modalityForTask,
  modelTasks,
  pillFace,
  routeChoices,
  selectRewriteDraftCatalog,
  studioModelNames,
  type RewriteDraftCandidate,
} from "../../../src/lib/models/rules";

function candidate(
  id: string,
  overrides: Partial<RewriteDraftCandidate> = {},
): RewriteDraftCandidate {
  return {
    id,
    modality: "chat",
    tier: "draft",
    retired: false,
    endpoint: "/generate",
    creditPrice: 1.5,
    latestAmountUsd: 0.25,
    ...overrides,
  };
}

const listItem: ChatListItem = {
  category: "Text to Text",
  group_of: "text",
  is_enabled: true,
  is_coming_soon: false,
  required_fields: ["prompt"],
  input_fields: ["prompt", "model"],
  family: "llm",
  name: "listed",
  endpoint: "/api/v1/generate",
};

test("a live price that is not above the stored cost is rejected", () => {
  expect(acceptsLiveCreditPrice({ live: true, creditPrice: 1, latestAmountUsd: 1 })).toBe(false);
  expect(acceptsLiveCreditPrice({ live: true, creditPrice: 0.5, latestAmountUsd: 1 })).toBe(false);
  expect(acceptsLiveCreditPrice({ live: true, creditPrice: null, latestAmountUsd: 1 })).toBe(false);
  expect(acceptsLiveCreditPrice({ live: true, creditPrice: null, latestAmountUsd: null })).toBe(false);
  expect(acceptsLiveCreditPrice({ live: true, creditPrice: 1.5, latestAmountUsd: 1 })).toBe(true);
  expect(acceptsLiveCreditPrice({ live: true, creditPrice: 1, latestAmountUsd: null })).toBe(true);
  expect(acceptsLiveCreditPrice({ live: false, creditPrice: 1, latestAmountUsd: 1 })).toBe(true);
  expect(acceptsLiveCreditPrice({ live: false, creditPrice: null, latestAmountUsd: 1 })).toBe(true);
});

test("selectChatDraft keeps the single public-list match until a route is used", () => {
  expect(selectChatDraft([listItem])).toBe(listItem);
  expect(selectChatDraft([listItem, { ...listItem, name: "other" }])).toBeNull();

  const first = candidate("row-a");
  const second = candidate("row-b", { creditPrice: 2, latestAmountUsd: 0.4 });
  expect(selectRewriteDraftCatalog([], null)).toBeNull();
  expect(selectRewriteDraftCatalog([first, second], null)).toBeNull();
  expect(quoteChatDraft(null)).toEqual({ ok: false, code: "below_cost" });
  expect(selectRewriteDraftCatalog([first], null)).toBe(first);
  expect(selectRewriteDraftCatalog([first, second], "row-b")).toBe(second);
  expect(selectRewriteDraftCatalog([first, second], "missing")).toBeNull();
  expect(selectRewriteDraftCatalog([first], "row-a")).toMatchObject({ id: "row-a" });
  expect(
    selectRewriteDraftCatalog([candidate("row-a", { retired: true })], "row-a"),
  ).toBeNull();
  expect(
    selectRewriteDraftCatalog([candidate("row-a", { modality: "image" })], "row-a"),
  ).toBeNull();
  expect(
    quoteChatDraft(
      selectRewriteDraftCatalog([first, second], "row-b")
        ? {
            creditPrice: second.creditPrice,
            latestAmountUsd: second.latestAmountUsd,
          }
        : null,
    ),
  ).toEqual({
    ok: true,
    creditCharge: 2,
    amountUsdEstimate: 0.4,
    balanceKind: "sandbox",
  });
});

test("task routes stay on the eight model tasks and the pills read assigned names", () => {
  expect(modelTasks.map((task) => task.stage)).toEqual([
    "rewrite",
    "extract",
    "sheet",
    "still",
    "motion",
    "video",
    "voice",
    "lipsync",
  ]);
  const stages: string[] = modelTasks.map((task) => task.stage);
  expect(stages).not.toContain("ingest");
  expect(stages).not.toContain("merge");
  expect(modalityForTask("rewrite")).toBe("chat");
  expect(modalityForTask("lipsync")).toBe("lipsync");
  expect(modalityForTask("ingest")).toBeNull();

  expect(
    routeChoices(
      [
        {
          id: "live-image",
          modality: "image",
          displayName: "Sheet draft",
          liveEnabled: true,
          retiredAt: null,
        },
        {
          id: "sandbox-image",
          modality: "image",
          displayName: "Hidden",
          liveEnabled: false,
          retiredAt: null,
        },
      ],
      "image",
      "sandbox-image",
    ).map((choice) => choice.id),
  ).toEqual(["live-image", "sandbox-image"]);

  expect(pillFace(null, null, "Not chosen")).toBe("Not chosen");
  expect(pillFace("Draft name", "Final name", "Not chosen")).toBe("Draft name");
  expect(pillFace(null, "Final name", "Not chosen")).toBe("Final name");
  expect(
    studioModelNames([
      { stage: "rewrite", tier: "draft", displayName: "Draft name", retired: false },
      { stage: "still", tier: "final", displayName: "Still final", retired: false },
      { stage: "sheet", tier: "final", displayName: "Sheet final", retired: false },
      { stage: "motion", tier: "draft", displayName: "Motion", retired: true },
    ]),
  ).toEqual({
    text: { draft: "Draft name", final: null },
    image: { draft: null, final: "Sheet final · Still final" },
    video: { draft: null, final: null },
  });
});

test("the catalog migration rejects a live price at cost and does not seed a model", () => {
  const sql = readFileSync("supabase/migrations/20261202235000_model_catalog_routes.sql", "utf8");
  expect(sql).toContain("price_not_above_cost");
  expect(sql).toContain("security definer");
  expect(sql).toContain("retired_at");
  expect(sql).toContain("task_routes");
  expect(sql).not.toMatch(/grant insert on table public\.model_catalog/i);
  expect(sql).not.toMatch(/grant update on table public\.model_catalog/i);
  expect(sql).not.toMatch(/grant delete on table public\.model_catalog/i);
  expect(sql).not.toMatch(/create policy model_catalog/i);
  expect(sql).not.toMatch(/deepseek|gpt-4|gpt-image|seedance|claude-3/i);
  expect(sql).not.toContain("'ingest'");
  expect(sql).not.toContain("'merge'");

  const page = readFileSync("src/app/(admin)/admin/models/page.tsx", "utf8");
  const form = readFileSync("src/app/(admin)/admin/models/catalog-form.tsx", "utf8");
  const routes = readFileSync("src/app/(admin)/admin/models/route-form.tsx", "utf8");
  const actions = readFileSync("src/app/(admin)/admin/models/actions.ts", "utf8");
  const pill = readFileSync("src/components/studio/ModelPill.tsx", "utf8");
  const bar = readFileSync("src/components/studio/StudioTopBar.tsx", "utf8");
  const joined = [page, form, routes, actions, pill, bar].join("\n");
  expect(form).toContain("Display name");
  expect(form).toContain("Modality");
  expect(form).toContain('label="Key"');
  expect(form).not.toContain("Request body");
  expect(form).not.toContain("Latest cost");
  expect(form).not.toContain("Credit price");
  expect(routes).toContain("modelTasks");
  expect(pill).toContain("modelMenuRows");
  expect(pill).toContain("Draft");
  expect(pill).toContain("Final");
  expect(joined).not.toMatch(/api[_-]?key/i);
  expect(bar).not.toContain("apiKey");
  expect(bar).not.toMatch(/deepseek|gpt-image|seedance/i);
});
