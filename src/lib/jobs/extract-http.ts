import { z } from "zod";
import type { ExtractKind } from "../domain/job";

export const extractValidationMessage = "Check the text and try again.";

const extractBodySchema = z.strictObject({
  episodeId: z.uuid(),
  kind: z.enum(["character", "scene", "prop"]),
});

export function parseExtractBody(
  body: unknown,
): { ok: true; episodeId: string; kind: ExtractKind } | { ok: false } {
  const parsed = extractBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  return { ok: true, episodeId: parsed.data.episodeId, kind: parsed.data.kind };
}

export type ExtractHttpError = {
  status: 400 | 401 | 403 | 404 | 409;
  code:
    | "unauthenticated"
    | "forbidden"
    | "validation"
    | "script_unlocked"
    | "recoverable"
    | "below_cost"
    | "balance_insufficient"
    | "concurrency_cap";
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
  script_unlocked: {
    status: 409,
    code: "script_unlocked",
    message: "The script is not locked. Extraction comes after a locked script.",
  },
  script_empty: {
    status: 409,
    code: "validation",
    message: "The locked script is empty.",
  },
  invalid_kind: {
    status: 400,
    code: "validation",
    message: extractValidationMessage,
  },
  extract_running: {
    status: 409,
    code: "validation",
    message: "That extraction is already running.",
  },
  recoverable: {
    status: 409,
    code: "recoverable",
    message: "Recover the extraction before starting another.",
  },
  below_cost: {
    status: 409,
    code: "below_cost",
    message: "The extraction price does not clear the provider cost.",
  },
  balance_insufficient: {
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this extraction.",
  },
  concurrency_cap: {
    status: 409,
    code: "concurrency_cap",
    message: "Too many jobs are already running.",
  },
} as const satisfies Record<string, ExtractHttpError>;

type ExtractRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is ExtractRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function extractRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapExtractRpcError(message: string): ExtractHttpError | null {
  const code = extractRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
