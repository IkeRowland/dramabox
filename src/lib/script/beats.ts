import { z } from "zod";
import { liveGenerationPausedMessage } from "../jobs/live-enqueue";

export type StoredBeat = {
  position: number;
  body: string;
};

export const beatValidationMessage = "Check the beats and try again.";

const lengthBody = z.strictObject({
  targetSeconds: z.number().int().positive(),
});

const beatsBody = z.strictObject({
  beats: z.array(z.string().trim().min(1)).max(100),
});

const acceptBody = z.strictObject({
  accept: z.literal(true),
});

const applyBody = z.strictObject({
  outputText: z.string(),
});

const quoteBody = z.strictObject({});

export type BeatWrite =
  | { kind: "length"; targetSeconds: number }
  | { kind: "beats"; beats: string[] }
  | { kind: "accept" }
  | { kind: "apply"; outputText: string };

export function parseBeatWrite(body: unknown): { ok: true; write: BeatWrite } | { ok: false } {
  const length = lengthBody.safeParse(body);
  if (length.success) {
    return { ok: true, write: { kind: "length", targetSeconds: length.data.targetSeconds } };
  }
  const beats = beatsBody.safeParse(body);
  if (beats.success) {
    return { ok: true, write: { kind: "beats", beats: beats.data.beats } };
  }
  const accept = acceptBody.safeParse(body);
  if (accept.success) {
    return { ok: true, write: { kind: "accept" } };
  }
  const applied = applyBody.safeParse(body);
  if (applied.success) {
    return { ok: true, write: { kind: "apply", outputText: applied.data.outputText } };
  }
  return { ok: false };
}

export function parseBeatQuote(body: unknown): { ok: true } | { ok: false } {
  if (!quoteBody.safeParse(body).success) return { ok: false };
  return { ok: true };
}

export function beatsFromModelOutput(text: string): string[] {
  const beats: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("Beat:")) continue;
    const body = trimmed.slice("Beat:".length).trim();
    if (body === "") continue;
    beats.push(body);
  }
  return beats;
}

export function beatsStoredOnSkip(): readonly string[] {
  return [];
}

export function rewritePlanReady(input: {
  targetSeconds: number | null;
  beatsAccepted: boolean;
  beats: readonly { body: string }[];
}): boolean {
  if (!input.beatsAccepted) return false;
  if (!Number.isInteger(input.targetSeconds) || (input.targetSeconds ?? 0) <= 0) return false;
  return input.beats.some((beat) => beat.body.trim() !== "");
}

export function acceptBeatsEnabled(input: {
  targetSeconds: number | null;
  beats: readonly { body: string }[];
  dirty: boolean;
}): boolean {
  if (input.dirty) return false;
  if (!Number.isInteger(input.targetSeconds) || (input.targetSeconds ?? 0) <= 0) return false;
  return input.beats.some((beat) => beat.body.trim() !== "");
}

export function readStoredBeats(value: unknown): StoredBeat[] | null {
  if (!Array.isArray(value)) return null;
  const beats: StoredBeat[] = [];
  for (const row of value) {
    if (typeof row !== "object" || row === null) return null;
    const record = row as { position?: unknown; body?: unknown };
    if (!Number.isInteger(record.position) || (record.position as number) <= 0) return null;
    if (typeof record.body !== "string" || record.body.trim() === "") return null;
    beats.push({ position: record.position as number, body: record.body });
  }
  return beats.sort((left, right) => left.position - right.position);
}

export type BeatHttpError = {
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
  invalid_length: {
    status: 409,
    code: "validation",
    message: "Set the episode length in whole seconds.",
  },
  invalid_beat: {
    status: 409,
    code: "validation",
    message: "Write each beat before saving.",
  },
  length_missing: {
    status: 409,
    code: "validation",
    message: "Set the episode length before accepting the beats.",
  },
  beats_empty: {
    status: 409,
    code: "validation",
    message: "Add a beat before accepting the list.",
  },
  length_unset: {
    status: 409,
    code: "validation",
    message: "Set the episode length before planning the beats.",
  },
  raw_empty: {
    status: 409,
    code: "validation",
    message: "Raw content has no text yet.",
  },
  beats_running: {
    status: 409,
    code: "validation",
    message: "A beat plan is already running.",
  },
  recoverable: {
    status: 409,
    code: "recoverable",
    message: "Recover the beat plan before starting another.",
  },
  below_cost: {
    status: 409,
    code: "below_cost",
    message: "The beat plan price does not clear the provider cost.",
  },
  balance_insufficient: {
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this beat plan.",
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
} as const satisfies Record<string, BeatHttpError>;

type BeatRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is BeatRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function beatRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapBeatRpcError(message: string): BeatHttpError | null {
  const code = beatRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
