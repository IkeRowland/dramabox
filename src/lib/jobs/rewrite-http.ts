import { z } from "zod";
import { liveGenerationPausedMessage } from "./live-enqueue";

export const rewriteValidationMessage = "Check the text and try again.";

const rewriteBodySchema = z.strictObject({});

export function parseRewriteBody(body: unknown): { ok: true } | { ok: false } {
  if (!rewriteBodySchema.safeParse(body).success) return { ok: false };
  return { ok: true };
}

export type RewriteHttpError = {
  status: 401 | 403 | 404 | 409;
  code:
    | "unauthenticated"
    | "forbidden"
    | "validation"
    | "recoverable"
    | "below_cost"
    | "balance_insufficient"
    | "concurrency_cap"
    | "organization_suspended"
    | "account_suspended";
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
  script_locked: {
    status: 409,
    code: "validation",
    message: "The script is locked.",
  },
  raw_empty: {
    status: 409,
    code: "validation",
    message: "Raw content has no text yet.",
  },
  beats_not_accepted: {
    status: 409,
    code: "validation",
    message: "Accept the beats before Rewrite.",
  },
  rewrite_running: {
    status: 409,
    code: "validation",
    message: "A rewrite is already running.",
  },
  recoverable: {
    status: 409,
    code: "recoverable",
    message: "Recover the rewrite before starting another.",
  },
  rewrite_finished: {
    status: 409,
    code: "validation",
    message: "Rewrite again is not available yet.",
  },
  below_cost: {
    status: 409,
    code: "below_cost",
    message: "The rewrite price does not clear the provider cost.",
  },
  balance_insufficient: {
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this rewrite.",
  },
  concurrency_cap: {
    status: 409,
    code: "concurrency_cap",
    message: "Too many jobs are already running.",
  },
  organization_suspended: {
    status: 403,
    code: "organization_suspended",
    message: "This organization is suspended. New jobs and checkout are refused.",
  },
  account_suspended: {
    status: 403,
    code: "account_suspended",
    message: "This account is suspended. Your sign-in stays valid, and new jobs are refused.",
  },
  live_generation_paused: {
    status: 409,
    code: "validation",
    message: liveGenerationPausedMessage,
  },
} as const satisfies Record<string, RewriteHttpError>;

type RewriteRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is RewriteRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function rewriteRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapRewriteRpcError(message: string): RewriteHttpError | null {
  const code = rewriteRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
