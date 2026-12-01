export type ChatListItem = {
  category: string;
  group_of: string;
  is_enabled: boolean;
  is_coming_soon: boolean;
  required_fields: readonly string[];
  input_fields: readonly string[];
  family: string;
  name: string;
  endpoint: string;
  endpoint_url?: string;
};

export type CatalogDraftRow = {
  id: string;
  modality: "chat";
  tier: "draft";
  endpoint: string;
  inputTemplate: unknown;
  latestAmountUsd: null;
  creditPrice: null;
  liveEnabled: false;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredIsPrompt(fields: readonly string[]): boolean {
  return fields.length === 1 && fields[0] === "prompt";
}

export function selectChatDraft<T extends ChatListItem>(models: readonly T[]): T | null {
  const matches = models.filter(
    (item) =>
      item.category === "Text to Text" &&
      item.group_of === "text" &&
      item.is_enabled === true &&
      item.is_coming_soon === false &&
      requiredIsPrompt(item.required_fields) &&
      item.input_fields.includes("prompt") &&
      item.input_fields.includes("model") &&
      item.family === "llm",
  );
  if (matches.length !== 1) return null;
  return matches[0] ?? null;
}

export function catalogRowFromDetail(
  listItem: Pick<ChatListItem, "name" | "endpoint">,
  detail: { input_schema: unknown },
): CatalogDraftRow {
  return {
    id: listItem.name,
    modality: "chat",
    tier: "draft",
    endpoint: listItem.endpoint,
    inputTemplate: detail.input_schema,
    latestAmountUsd: null,
    creditPrice: null,
    liveEnabled: false,
  };
}

export function buildChatBody(
  inputTemplate: unknown,
  rawText: string,
): { prompt: string } | null {
  if (!isRecord(inputTemplate)) return null;
  const required = inputTemplate.required;
  if (!Array.isArray(required) || !requiredIsPrompt(required)) return null;
  const properties = inputTemplate.properties;
  if (!isRecord(properties)) return null;
  const prompt = properties.prompt;
  if (!isRecord(prompt) || prompt.type !== "string") return null;
  return { prompt: rawText };
}

export function priceAboveCost(amountUsd: number): number | null {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return null;
  const rendered = amountUsd.toFixed(12);
  const [wholeText, fraction = ""] = rendered.split(".");
  const head = Number(fraction.slice(0, 4) || "0");
  const tail = fraction.slice(4);
  const bump = /[1-9]/.test(tail) ? 1 : 0;
  let whole = Number(wholeText);
  let units = head + bump + 1;
  if (units >= 10000) {
    whole += Math.floor(units / 10000);
    units %= 10000;
  }
  const price = Number((whole + units / 10000).toFixed(4));
  if (!Number.isFinite(price) || price <= amountUsd) return null;
  return price;
}
