import { expect, test } from "vitest";
import {
  buildChatBody,
  catalogRowFromDetail,
  priceAboveCost,
  selectChatDraft,
  type ChatListItem,
} from "../../../src/lib/jobs/catalog";

function listItem(name: "router" | "other", overrides: Partial<ChatListItem> = {}): ChatListItem {
  return {
    category: "Text to Text",
    group_of: "text",
    is_enabled: true,
    is_coming_soon: false,
    required_fields: ["prompt"],
    input_fields: ["prompt", "model"],
    family: "llm",
    name,
    endpoint: "/api/v1/generate",
    endpoint_url: "playground-slug",
    ...overrides,
  };
}

const promptSchema = {
  required: ["prompt"],
  properties: {
    prompt: { type: "string" },
    model: { type: "string" },
  },
};

test("the chat draft selector returns the single match and null otherwise", () => {
  expect(selectChatDraft([])).toBeNull();
  expect(selectChatDraft([listItem("router", { is_coming_soon: true })])).toBeNull();

  const router = listItem("router");
  const other = listItem("other");
  expect(selectChatDraft([router, other])).toBeNull();
  expect(selectChatDraft([router])).toBe(router);
});

test("a catalog row stores the endpoint path and leaves both prices empty", () => {
  const source = listItem("router");
  const row = catalogRowFromDetail(source, { input_schema: promptSchema });
  expect(source.endpoint_url).toBe("playground-slug");
  expect(row.endpoint).toBe("/api/v1/generate");
  expect(row).not.toHaveProperty("endpoint_url");
  expect(row.latestAmountUsd).toBeNull();
  expect(row.creditPrice).toBeNull();
  expect(row.modality).toBe("chat");
  expect(row.tier).toBe("draft");
  expect(row.id).toBe("router");
  expect(row.liveEnabled).toBe(false);
  expect(row.inputTemplate).toBe(promptSchema);
});

test("the chat body is the raw prompt only when prompt is the only required string", () => {
  expect(buildChatBody(promptSchema, "raw")).toEqual({ prompt: "raw" });
  expect(
    buildChatBody(
      {
        required: ["model"],
        properties: { model: { type: "string" }, prompt: { type: "string" } },
      },
      "raw",
    ),
  ).toBeNull();
  expect(
    buildChatBody(
      {
        required: ["prompt", "model"],
        properties: { prompt: { type: "string" }, model: { type: "string" } },
      },
      "raw",
    ),
  ).toBeNull();
});

test("the sandbox floor rounds up to 4 decimals and adds the smallest credit step", () => {
  expect(priceAboveCost(0.0042)).toBe(0.0043);
  expect(priceAboveCost(0.25)).toBe(0.2501);
  expect(priceAboveCost(0)).toBeNull();
});
