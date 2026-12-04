import { z } from "zod";

export const placeValidationMessage = "Check the text and try again.";

const assignSchema = z.strictObject({
  action: z.literal("assign"),
  episodeId: z.uuid(),
  assetId: z.uuid(),
  placeId: z.uuid(),
});

const linesSchema = z.strictObject({
  action: z.literal("lines"),
  episodeId: z.uuid(),
  placeId: z.uuid(),
  light: z.string(),
  ground: z.string(),
  movement: z.string(),
  distinguish: z.string(),
});

export type AssignPlaceBody = z.infer<typeof assignSchema>;

export type PlaceLinesBody = {
  action: "lines";
  episodeId: string;
  placeId: string;
  light: string;
  ground: string;
  movement: string;
  distinguish: string;
};

export function parsePlaceBody(
  body: unknown,
): { ok: true; value: AssignPlaceBody | PlaceLinesBody } | { ok: false } {
  if (!body || typeof body !== "object" || !("action" in body)) return { ok: false };
  const action = (body as { action?: unknown }).action;
  if (action === "assign") {
    const parsed = assignSchema.safeParse(body);
    if (!parsed.success) return { ok: false };
    return { ok: true, value: parsed.data };
  }
  if (action === "lines") {
    const parsed = linesSchema.safeParse(body);
    if (!parsed.success) return { ok: false };
    const light = parsed.data.light.trim();
    const ground = parsed.data.ground.trim();
    const movement = parsed.data.movement.trim();
    const distinguish = parsed.data.distinguish.trim();
    if (light === "" || ground === "" || movement === "" || distinguish === "") return { ok: false };
    return {
      ok: true,
      value: { action: "lines", episodeId: parsed.data.episodeId, placeId: parsed.data.placeId, light, ground, movement, distinguish },
    };
  }
  return { ok: false };
}

export type PlaceHttpError = {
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
  asset_not_found: {
    status: 404,
    code: "forbidden",
    message: "That asset could not be found.",
  },
  place_not_found: {
    status: 404,
    code: "forbidden",
    message: "That city could not be found.",
  },
  blank_place: {
    status: 400,
    code: "validation",
    message: placeValidationMessage,
  },
} as const satisfies Record<string, PlaceHttpError>;

type PlaceRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is PlaceRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function placeRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapPlaceRpcError(message: string): PlaceHttpError | null {
  const code = placeRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
