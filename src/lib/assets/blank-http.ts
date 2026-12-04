import { z } from "zod";

export const blankValidationMessage = "Enter one line.";

const blankFields = ["age impression", "hair", "build", "materials"] as const;

const decideSchema = z.strictObject({
  episodeId: z.uuid(),
  assetId: z.uuid(),
  field: z.enum(blankFields),
  decision: z.string(),
});

export type DecideBlankBody = {
  episodeId: string;
  assetId: string;
  field: (typeof blankFields)[number];
  decision: string;
};

export function parseDecideBlankBody(body: unknown): { ok: true; value: DecideBlankBody } | { ok: false } {
  const parsed = decideSchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  const decision = parsed.data.decision.trim();
  if (decision === "" || decision.includes("\n") || decision.includes("\r")) return { ok: false };
  return { ok: true, value: { ...parsed.data, decision } };
}

export type BlankHttpError = {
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
  blank_not_found: {
    status: 404,
    code: "forbidden",
    message: "That blank could not be found.",
  },
  site_not_found: {
    status: 404,
    code: "forbidden",
    message: "That site could not be found.",
  },
  blank_decision: {
    status: 400,
    code: "validation",
    message: blankValidationMessage,
  },
} as const satisfies Record<string, BlankHttpError>;

type BlankRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is BlankRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function blankRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapBlankRpcError(message: string): BlankHttpError | null {
  const code = blankRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
