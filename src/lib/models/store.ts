import { createClient } from "../supabase/server";
import {
  modelModalities,
  modelTasks,
  modelTiers,
  type ModelModality,
  type ModelTaskStage,
  type ModelTier,
} from "./rules";

export class ModelStoreError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "ModelStoreError";
    this.code = code;
  }
}

export type CatalogProvider = {
  id: string;
  name: string;
  keySaved: boolean;
};

export type CatalogRecord = {
  id: string;
  providerId: string | null;
  providerName: string | null;
  displayName: string;
  modality: ModelModality;
  tier: ModelTier;
  endpoint: string;
  latestAmountUsd: number | null;
  creditPrice: number | null;
  liveEnabled: boolean;
  retiredAt: string | null;
  inputTemplate: unknown;
};

export type TaskRouteRecord = {
  stage: ModelTaskStage;
  tier: ModelTier;
  modelId: string;
};

export type ModelConsole = {
  providers: CatalogProvider[];
  rows: CatalogRecord[];
  routes: TaskRouteRecord[];
};

const knownErrors = [
  "not_authenticated",
  "not_platform_admin",
  "unknown_provider",
  "invalid_display_name",
  "invalid_modality",
  "invalid_tier",
  "invalid_endpoint",
  "invalid_cost",
  "invalid_price",
  "price_not_above_cost",
  "invalid_template",
  "model_not_found",
  "model_retired",
  "modality_mismatch",
  "invalid_route",
  "model_not_live",
  "model_not_routable",
] as const;

function raiseRpc(error: { message: string } | null): void {
  if (!error) return;
  for (const code of knownErrors) {
    if (error.message.includes(code)) throw new ModelStoreError(code);
  }
  throw new ModelStoreError("failed");
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isModality(value: string): value is ModelModality {
  return (modelModalities as readonly string[]).includes(value);
}

function isTier(value: string): value is ModelTier {
  return (modelTiers as readonly string[]).includes(value);
}

function isStage(value: string): value is ModelTaskStage {
  return modelTasks.some((task) => task.stage === value);
}

type CatalogRow = {
  id: string;
  provider_id: string | null;
  display_name: string | null;
  modality: string;
  tier: string;
  endpoint: string;
  latest_amount_usd: unknown;
  credit_price: unknown;
  live_enabled: boolean;
  retired_at: string | null;
  input_template: unknown;
};

export async function loadModelConsole(): Promise<ModelConsole> {
  const supabase = await createClient();
  const [providers, catalog, routes] = await Promise.all([
    supabase.rpc("list_model_providers"),
    supabase
      .from("model_catalog")
      .select(
        "id, provider_id, display_name, modality, tier, endpoint, latest_amount_usd, credit_price, live_enabled, retired_at, input_template",
      ),
    supabase.from("task_routes").select("stage, tier, model_id"),
  ]);

  if (providers.error) raiseRpc(providers.error);
  if (catalog.error) throw new ModelStoreError("failed");
  if (routes.error) throw new ModelStoreError("failed");

  const providerRows: CatalogProvider[] = [];
  for (const row of (providers.data ?? []) as Array<{ id?: unknown; name?: unknown }>) {
    if (typeof row.id !== "string" || typeof row.name !== "string" || row.id === "fal") continue;
    providerRows.push({ id: row.id, name: row.name, keySaved: false });
  }
  providerRows.sort((left, right) => left.name.localeCompare(right.name));

  const names = new Map(providerRows.map((provider) => [provider.id, provider.name]));
  const records: CatalogRecord[] = [];
  for (const row of (catalog.data ?? []) as CatalogRow[]) {
    if (!isModality(row.modality) || !isTier(row.tier) || typeof row.endpoint !== "string") continue;
    const providerId = typeof row.provider_id === "string" ? row.provider_id : null;
    records.push({
      id: row.id,
      providerId,
      providerName: providerId ? (names.get(providerId) ?? providerId) : null,
      displayName: typeof row.display_name === "string" ? row.display_name : "",
      modality: row.modality,
      tier: row.tier,
      endpoint: row.endpoint,
      latestAmountUsd: finiteNumber(row.latest_amount_usd),
      creditPrice: finiteNumber(row.credit_price),
      liveEnabled: row.live_enabled === true,
      retiredAt: typeof row.retired_at === "string" ? row.retired_at : null,
      inputTemplate: row.input_template,
    });
  }

  records.sort((left, right) => {
    if (Boolean(left.retiredAt) !== Boolean(right.retiredAt)) return left.retiredAt ? 1 : -1;
    return left.displayName.localeCompare(right.displayName);
  });

  const assignments: TaskRouteRecord[] = [];
  for (const row of (routes.data ?? []) as Array<{ stage?: unknown; tier?: unknown; model_id?: unknown }>) {
    if (typeof row.stage !== "string" || typeof row.tier !== "string" || typeof row.model_id !== "string") {
      continue;
    }
    if (!isStage(row.stage) || !isTier(row.tier)) continue;
    assignments.push({ stage: row.stage, tier: row.tier, modelId: row.model_id });
  }

  return { providers: providerRows, rows: records, routes: assignments };
}

export async function saveModelCatalog(input: {
  modelId: string;
  providerId: string;
  displayName: string;
  modality: ModelModality;
  tier: ModelTier;
  endpoint: string;
  latestAmountUsd: number | null;
  creditPrice: number | null;
  live: boolean;
  inputTemplate: Record<string, unknown>;
}): Promise<string> {
  const supabase = await createClient();
  const saved = await supabase.rpc("save_model_catalog", {
    model_id: input.modelId,
    provider_id: input.providerId,
    display_name: input.displayName,
    modality: input.modality,
    tier: input.tier,
    endpoint: input.endpoint,
    latest_amount_usd: input.latestAmountUsd,
    credit_price: input.creditPrice,
    live_enabled: input.live,
    input_template: input.inputTemplate,
  });
  raiseRpc(saved.error);
  if (typeof saved.data !== "string" || saved.data === "") throw new ModelStoreError("failed");
  return saved.data;
}

export async function retireModelCatalog(modelId: string): Promise<void> {
  const supabase = await createClient();
  const retired = await supabase.rpc("retire_model_catalog", { model_id: modelId });
  raiseRpc(retired.error);
}

export async function saveTaskRoute(input: {
  stage: ModelTaskStage;
  tier: ModelTier;
  modelId: string;
}): Promise<void> {
  const supabase = await createClient();
  const saved = await supabase.rpc("save_task_route", {
    stage: input.stage,
    tier: input.tier,
    model_id: input.modelId === "" ? null : input.modelId,
  });
  raiseRpc(saved.error);
}
