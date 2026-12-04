import { z } from "zod";
import { openFactsRefusal } from "../assets/blanks";

export const stillPromptValidationMessage = "Check the text and try again.";

const stillPromptBodySchema = z.strictObject({
  episodeId: z.uuid(),
  assetId: z.uuid(),
});

export function parseStillPromptBody(
  body: unknown,
): { ok: true; episodeId: string; assetId: string } | { ok: false } {
  const parsed = stillPromptBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  return { ok: true, episodeId: parsed.data.episodeId, assetId: parsed.data.assetId };
}

export type StillPromptHttpError = {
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
    message: "The script is not locked. A still prompt comes after a locked script.",
  },
  script_empty: {
    status: 409,
    code: "validation",
    message: "The locked script is empty.",
  },
  asset_not_found: {
    status: 404,
    code: "forbidden",
    message: "That asset could not be found.",
  },
  blank_visual_style: {
    status: 409,
    code: "validation",
    message: "The project has no visual-style fragment.",
  },
  prompt_running: {
    status: 409,
    code: "validation",
    message: "That still prompt is already running.",
  },
  recoverable: {
    status: 409,
    code: "recoverable",
    message: "Recover the still prompt before starting another.",
  },
  below_cost: {
    status: 409,
    code: "below_cost",
    message: "The still-prompt price does not clear the provider cost.",
  },
  balance_insufficient: {
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this still prompt.",
  },
  concurrency_cap: {
    status: 409,
    code: "concurrency_cap",
    message: "Too many jobs are already running.",
  },
} as const satisfies Record<string, StillPromptHttpError>;

type StillPromptRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is StillPromptRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function stillPromptRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapStillPromptRpcError(message: string): StillPromptHttpError | null {
  const code = stillPromptRpcCode(message);
  if (code.startsWith(openFactsRefusal)) {
    return { status: 409, code: "validation", message: code };
  }
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
