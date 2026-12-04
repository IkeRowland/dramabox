import { z } from "zod";

export const speechValidationMessage = "Keep the note and the sample on one line each.";

const speechSchema = z.strictObject({
  episodeId: z.uuid(),
  assetId: z.uuid(),
  speechNote: z.string(),
  speechSample: z.string(),
});

export type SaveSpeechBody = {
  episodeId: string;
  assetId: string;
  speechNote: string;
  speechSample: string;
};

function oneLine(value: string): string | null {
  if (value.includes("\n") || value.includes("\r")) return null;
  return value.trim();
}

export function parseSaveSpeechBody(body: unknown): { ok: true; value: SaveSpeechBody } | { ok: false } {
  const parsed = speechSchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  const speechNote = oneLine(parsed.data.speechNote);
  const speechSample = oneLine(parsed.data.speechSample);
  if (speechNote === null || speechSample === null) return { ok: false };
  return {
    ok: true,
    value: {
      episodeId: parsed.data.episodeId,
      assetId: parsed.data.assetId,
      speechNote,
      speechSample,
    },
  };
}

export type SpeechHttpError = {
  status: 400 | 401 | 403 | 404;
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
  asset_not_found: {
    status: 404,
    code: "forbidden",
    message: "That asset could not be found.",
  },
  speech_line: {
    status: 400,
    code: "validation",
    message: speechValidationMessage,
  },
} as const satisfies Record<string, SpeechHttpError>;

type SpeechRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is SpeechRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function speechRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapSpeechRpcError(message: string): SpeechHttpError | null {
  const code = speechRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
