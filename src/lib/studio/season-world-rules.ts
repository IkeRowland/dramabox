import { z } from "zod";

const seasonWorldRulesSchema = z.strictObject({
  episodeId: z.uuid(),
  worldRules: z.string(),
});

export type SeasonWorldRulesInput = z.infer<typeof seasonWorldRulesSchema>;

export type SeasonWorldRulesFailure = {
  code: "unauthenticated" | "forbidden" | "validation";
  message: string;
};

const worldRulesErrors = {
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
  invalid_world_rules: {
    code: "validation",
    message: "Check the text and try again.",
  },
} as const satisfies Record<string, SeasonWorldRulesFailure>;

type WorldRulesCode = keyof typeof worldRulesErrors;

function firstLineCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export function parseSeasonWorldRules(input: unknown): SeasonWorldRulesInput | null {
  const parsed = seasonWorldRulesSchema.safeParse(input);
  if (!parsed.success) return null;
  return parsed.data;
}

export function mapSeasonWorldRulesError(message: string): SeasonWorldRulesFailure | null {
  const code = firstLineCode(message);
  if (!Object.hasOwn(worldRulesErrors, code)) return null;
  return worldRulesErrors[code as WorldRulesCode];
}
