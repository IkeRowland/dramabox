import { z } from "zod";

export const storyboardValidationMessage = "Check the text and try again.";

const descriptionBody = z.strictObject({
  description: z.string(),
});

const atmosphereBody = z.strictObject({
  atmosphere: z.string(),
});

const durationBody = z.strictObject({
  durationSeconds: z.number().int(),
});

const videoPromptBody = z.strictObject({
  videoPrompt: z.string(),
});

const shotTypeBody = z.strictObject({
  shotType: z.string(),
});

const cameraAngleBody = z.strictObject({
  cameraAngle: z.string(),
});

const shotFieldBodySchema = z.union([
  descriptionBody,
  atmosphereBody,
  durationBody,
  videoPromptBody,
  shotTypeBody,
  cameraAngleBody,
]);

const bridgeBodySchema = z.strictObject({
  afterShotId: z.uuid(),
});

const deleteBridgeBodySchema = z.strictObject({
  shotId: z.uuid(),
});

export type ShotFieldBody =
  | { field: "description"; description: string }
  | { field: "atmosphere"; atmosphere: string }
  | { field: "duration"; durationSeconds: number }
  | { field: "video_prompt"; videoPrompt: string }
  | { field: "shot_type"; shotType: string }
  | { field: "camera_angle"; cameraAngle: string };

export function parseBridgeBody(body: unknown): { ok: true; afterShotId: string } | { ok: false } {
  const parsed = bridgeBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  return { ok: true, afterShotId: parsed.data.afterShotId };
}

export function parseDeleteBridgeBody(body: unknown): { ok: true; shotId: string } | { ok: false } {
  const parsed = deleteBridgeBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  return { ok: true, shotId: parsed.data.shotId };
}

export function parseShotFieldBody(body: unknown): { ok: true; body: ShotFieldBody } | { ok: false } {
  const parsed = shotFieldBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  if ("description" in parsed.data) {
    return { ok: true, body: { field: "description", description: parsed.data.description } };
  }
  if ("atmosphere" in parsed.data) {
    return { ok: true, body: { field: "atmosphere", atmosphere: parsed.data.atmosphere } };
  }
  if ("durationSeconds" in parsed.data) {
    return { ok: true, body: { field: "duration", durationSeconds: parsed.data.durationSeconds } };
  }
  if ("shotType" in parsed.data) {
    return { ok: true, body: { field: "shot_type", shotType: parsed.data.shotType } };
  }
  if ("cameraAngle" in parsed.data) {
    return { ok: true, body: { field: "camera_angle", cameraAngle: parsed.data.cameraAngle } };
  }
  return { ok: true, body: { field: "video_prompt", videoPrompt: parsed.data.videoPrompt } };
}

export type StoryboardHttpError = {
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
  shot_not_found: {
    status: 404,
    code: "forbidden",
    message: "That episode could not be found.",
  },
  script_unlocked: {
    status: 409,
    code: "script_unlocked",
    message: "The script is not locked. Storyboard breakdown comes after a locked script.",
  },
  script_empty: {
    status: 409,
    code: "validation",
    message: storyboardValidationMessage,
  },
  storyboard_running: {
    status: 409,
    code: "validation",
    message: "That storyboard is already running.",
  },
  storyboard_not_ready: {
    status: 409,
    code: "validation",
    message: "Storyboard breakdown comes after this episode has a character and a scene.",
  },
  invalid_field: {
    status: 409,
    code: "validation",
    message: storyboardValidationMessage,
  },
  invalid_segment: {
    status: 409,
    code: "validation",
    message: storyboardValidationMessage,
  },
  blank_storyboard: {
    status: 409,
    code: "validation",
    message: storyboardValidationMessage,
  },
  recoverable: {
    status: 409,
    code: "recoverable",
    message: "Recover the storyboard before starting another.",
  },
  invalid_duration: {
    status: 409,
    code: "validation",
    message: "Shot length is 8 to 15 seconds.",
  },
  bridge_not_offered: {
    status: 409,
    code: "validation",
    message: "Add a bridge only between two shots in different cities.",
  },
  bridge_not_found: {
    status: 404,
    code: "forbidden",
    message: "That bridge could not be found.",
  },
  below_cost: {
    status: 409,
    code: "below_cost",
    message: "The storyboard price does not clear the provider cost.",
  },
  balance_insufficient: {
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this storyboard.",
  },
  concurrency_cap: {
    status: 409,
    code: "concurrency_cap",
    message: "Too many jobs are already running.",
  },
} as const satisfies Record<string, StoryboardHttpError>;

type StoryboardRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is StoryboardRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function storyboardRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapStoryboardRpcError(message: string): StoryboardHttpError | null {
  const code = storyboardRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
