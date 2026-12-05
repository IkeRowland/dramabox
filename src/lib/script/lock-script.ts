import { z } from "zod";

const lockBody = z.strictObject({
  action: z.literal("lock"),
  confirmRepeat: z.boolean(),
});

const unlockBody = z.strictObject({
  action: z.literal("unlock"),
  confirmClear: z.boolean(),
});

const lockRequestSchema = z.union([lockBody, unlockBody]);

export type LockRequest = z.infer<typeof lockRequestSchema>;

export function parseLockBody(body: unknown): LockRequest | null {
  const parsed = lockRequestSchema.safeParse(body);
  if (!parsed.success) return null;
  return parsed.data;
}

const reversalRepeatPrefix = "This beat repeats the reversal from the previous locked episode: ";
const reversalRepeatSuffix = " Edit the script or confirm it before lock.";

export function reversalRepeatMessage(mechanism: string): string | null {
  const trimmed = mechanism.trim();
  if (trimmed.length === 0) return null;
  return `${reversalRepeatPrefix}${trimmed}${reversalRepeatSuffix}`;
}

export function isReversalRepeatMessage(message: string): boolean {
  if (!message.startsWith(reversalRepeatPrefix) || !message.endsWith(reversalRepeatSuffix)) {
    return false;
  }
  if (message.length < reversalRepeatPrefix.length + reversalRepeatSuffix.length) return false;
  const mechanism = message.slice(
    reversalRepeatPrefix.length,
    message.length - reversalRepeatSuffix.length,
  );
  return reversalRepeatMessage(mechanism) === message;
}

export const unlockWarning = "Unlocking clears image and shot approvals. The files stay.";

export const lockUnavailableName = "Lock is unavailable until the script is saved.";

export const missingSceneHeadingMessage = "Write a scene heading before locking.";

export function scriptHasSceneHeading(script: string): boolean {
  return /^## S/m.test(script);
}

export type LockRpcError = {
  status: 401 | 403 | 404 | 409;
  code: "unauthenticated" | "forbidden" | "validation" | "script_unlocked";
  message: string;
};

function firstLineCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapLockRpcError(message: string): LockRpcError | null {
  const code = firstLineCode(message);
  if (code === "not_authenticated") {
    return { status: 401, code: "unauthenticated", message: "You need to sign in." };
  }
  if (code === "forbidden") {
    return { status: 403, code: "forbidden", message: "You are not in an organization." };
  }
  if (code === "episode_not_found") {
    return { status: 404, code: "forbidden", message: "That episode could not be found." };
  }
  if (code === "script_empty") {
    return { status: 409, code: "validation", message: "Save a script before locking it." };
  }
  if (code === "unlock_unconfirmed") {
    return { status: 409, code: "validation", message: unlockWarning };
  }
  if (code === "script_unlocked") {
    return { status: 409, code: "script_unlocked", message: "The script is not locked." };
  }
  if (code === "scene_number_used") {
    return { status: 409, code: "validation", message: "That scene number is already used." };
  }
  if (code === "reversal_repeat") {
    const mechanism = message.trim().split("\n")[1]?.trim() ?? "";
    const text = reversalRepeatMessage(mechanism);
    if (!text) return null;
    return { status: 409, code: "validation", message: text };
  }
  return null;
}
