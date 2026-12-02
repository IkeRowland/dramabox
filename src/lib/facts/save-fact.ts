import { z } from "zod";
import type { Fact, FactKind } from "../domain/fact";
import { parseEpisodeId } from "../script/save-raw";

export const factValidationMessage = "Check the fact and try again.";

const factKinds = ["motive", "wardrobe", "prop", "event"] as const;

const factBodySchema = z.strictObject({
  id: z.string().optional(),
  kind: z.enum(factKinds),
  subject: z.string(),
  statement: z.string(),
  stillTrue: z.boolean(),
});

export type FactBody = z.infer<typeof factBodySchema>;

export function parseFactBody(body: unknown): FactBody | null {
  const parsed = factBodySchema.safeParse(body);
  if (!parsed.success) return null;
  if (parsed.data.id !== undefined && parseEpisodeId(parsed.data.id) === null) return null;
  return parsed.data;
}

export function isFactKind(value: unknown): value is FactKind {
  return value === "motive" || value === "wardrobe" || value === "prop" || value === "event";
}

export function mapFactRow(row: unknown): Fact | null {
  if (typeof row !== "object" || row === null || Array.isArray(row)) return null;
  const record = row as {
    id?: unknown;
    episode_id?: unknown;
    kind?: unknown;
    subject?: unknown;
    statement?: unknown;
    still_true?: unknown;
    source_episode_id?: unknown;
  };
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (typeof record.episode_id !== "string") return null;
  if (!isFactKind(record.kind)) return null;
  if (typeof record.subject !== "string") return null;
  if (typeof record.statement !== "string") return null;
  if (typeof record.still_true !== "boolean") return null;
  if (typeof record.source_episode_id !== "string") return null;
  return {
    id: record.id,
    episodeId: record.episode_id,
    kind: record.kind,
    subject: record.subject,
    statement: record.statement,
    stillTrue: record.still_true,
    sourceEpisodeId: record.source_episode_id,
  };
}

export function mapFactJson(row: unknown): Fact | null {
  if (typeof row !== "object" || row === null || Array.isArray(row)) return null;
  const record = row as {
    id?: unknown;
    episodeId?: unknown;
    kind?: unknown;
    subject?: unknown;
    statement?: unknown;
    stillTrue?: unknown;
    sourceEpisodeId?: unknown;
  };
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (typeof record.episodeId !== "string") return null;
  if (!isFactKind(record.kind)) return null;
  if (typeof record.subject !== "string") return null;
  if (typeof record.statement !== "string") return null;
  if (typeof record.stillTrue !== "boolean") return null;
  if (typeof record.sourceEpisodeId !== "string") return null;
  return {
    id: record.id,
    episodeId: record.episodeId,
    kind: record.kind,
    subject: record.subject,
    statement: record.statement,
    stillTrue: record.stillTrue,
    sourceEpisodeId: record.sourceEpisodeId,
  };
}

export type SaveFactRpcError = {
  status: 400 | 401 | 403 | 404 | 409;
  code: "unauthenticated" | "forbidden" | "validation";
  message: string;
};

const rpcErrors = {
  not_authenticated: {
    status: 401,
    code: "unauthenticated",
    message: "You need to sign in.",
  },
  forbidden: {
    status: 403,
    code: "forbidden",
    message: "You are not in an organization.",
  },
  episode_not_found: {
    status: 404,
    code: "forbidden",
    message: "That episode could not be found.",
  },
  fact_not_found: {
    status: 404,
    code: "forbidden",
    message: "That fact could not be found.",
  },
  script_locked: {
    status: 409,
    code: "validation",
    message: "The script is locked.",
  },
  invalid_fact: {
    status: 400,
    code: "validation",
    message: factValidationMessage,
  },
} as const satisfies Record<string, SaveFactRpcError>;

type SaveFactRpcCode = keyof typeof rpcErrors;

function factRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapSaveFactRpcError(message: string): SaveFactRpcError | null {
  const code = factRpcCode(message);
  if (!Object.hasOwn(rpcErrors, code)) return null;
  return rpcErrors[code as SaveFactRpcCode];
}
