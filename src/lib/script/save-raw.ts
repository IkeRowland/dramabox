import { z } from "zod";
import { bannedWordBlockMessage } from "./banned-words";

export const saveRawValidationMessage = "Check the text and try again.";

const rawTextBody = z.strictObject({
  rawText: z.string(),
});

const skipRewriteBody = z.strictObject({
  skipRewrite: z.literal(true),
});

const scriptBody = z.strictObject({
  script: z.string(),
});

export const saveRawBodySchema = z.union([rawTextBody, skipRewriteBody, scriptBody]);

export type SaveRawBody = z.infer<typeof saveRawBodySchema>;

export function parseSaveRawBody(
  body: unknown,
): { ok: true; body: SaveRawBody } | { ok: false } {
  const parsed = saveRawBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  return { ok: true, body: parsed.data };
}

export function parseEpisodeId(value: string): string | null {
  if (!z.uuid().safeParse(value).success) return null;
  return value;
}

export type SaveRawRpcError = {
  status: 401 | 403 | 404 | 409;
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
  script_locked: {
    status: 409,
    code: "validation",
    message: "The script is locked.",
  },
  scene_number_used: {
    status: 409,
    code: "validation",
    message: "That scene number is already used.",
  },
  raw_empty: {
    status: 409,
    code: "validation",
    message: "Raw content has no text yet.",
  },
} as const satisfies Record<string, SaveRawRpcError>;

type SaveRawRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is SaveRawRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function saveRawRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapSaveRawRpcError(message: string): SaveRawRpcError | null {
  const code = saveRawRpcCode(message);
  if (isRpcCode(code)) return rpcErrors[code];
  if (code.startsWith("banned_word:")) {
    const word = code.slice(code.indexOf(":") + 1).trim();
    if (word.length === 0) return null;
    return {
      status: 409,
      code: "validation",
      message: bannedWordBlockMessage(word),
    };
  }
  return null;
}
