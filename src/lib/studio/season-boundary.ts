import { z } from "zod";

const seasonBoundarySchema = z.strictObject({
  episodeId: z.uuid(),
  boundary: z.string(),
});

export type SeasonBoundaryInput = z.infer<typeof seasonBoundarySchema>;

export type SeasonBoundaryFailure = {
  code: "unauthenticated" | "forbidden" | "validation";
  message: string;
};

const boundaryErrors = {
  not_authenticated: {
    code: "unauthenticated",
    message: "You need to sign in.",
  },
  forbidden: {
    code: "forbidden",
    message: "You are not in an organization.",
  },
  season_not_found: {
    code: "validation",
    message: "That season could not be found.",
  },
  invalid_boundary: {
    code: "validation",
    message: "The season ending is one line.",
  },
} as const satisfies Record<string, SeasonBoundaryFailure>;

type BoundaryCode = keyof typeof boundaryErrors;

function firstLineCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function parseSeasonBoundary(input: unknown): SeasonBoundaryInput | null {
  const parsed = seasonBoundarySchema.safeParse(input);
  if (!parsed.success) return null;
  return parsed.data;
}

export function mapSeasonBoundaryError(message: string): SeasonBoundaryFailure | null {
  const code = firstLineCode(message);
  if (!Object.hasOwn(boundaryErrors, code)) return null;
  return boundaryErrors[code as BoundaryCode];
}
