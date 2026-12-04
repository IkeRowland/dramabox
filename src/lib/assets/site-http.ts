import { z } from "zod";

export const siteValidationMessage = "Check the text and try again.";

const saveSchema = z.strictObject({
  episodeId: z.uuid(),
  assetId: z.uuid(),
  siteId: z.uuid(),
  side: z.enum(["interior", "exterior"]),
  materials: z.string(),
  condition: z.string(),
});

export type SaveSiteBody = {
  episodeId: string;
  assetId: string;
  siteId: string;
  side: "interior" | "exterior";
  materials: string;
  condition: string;
};

export function parseSiteBody(body: unknown): { ok: true; value: SaveSiteBody } | { ok: false } {
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  const materials = parsed.data.materials.trim();
  const condition = parsed.data.condition.trim();
  if (materials === "" || condition === "") return { ok: false };
  return {
    ok: true,
    value: {
      episodeId: parsed.data.episodeId,
      assetId: parsed.data.assetId,
      siteId: parsed.data.siteId,
      side: parsed.data.side,
      materials,
      condition,
    },
  };
}

export type SiteHttpError = {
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
  site_not_found: {
    status: 404,
    code: "forbidden",
    message: "That site could not be found.",
  },
  blank_site: {
    status: 400,
    code: "validation",
    message: siteValidationMessage,
  },
} as const satisfies Record<string, SiteHttpError>;

type SiteRpcCode = keyof typeof rpcErrors;

function isRpcCode(value: string): value is SiteRpcCode {
  return Object.hasOwn(rpcErrors, value);
}

export function siteRpcCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function mapSiteRpcError(message: string): SiteHttpError | null {
  const code = siteRpcCode(message);
  if (!isRpcCode(code)) return null;
  return rpcErrors[code];
}
