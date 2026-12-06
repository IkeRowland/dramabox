import { after } from "next/server";
import { z } from "zod";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../lib/auth/require-member";
import { assertGenerationAllowed } from "../../../lib/jobs/generation-allowed";
import { gateSourceCreate } from "../../../lib/projects/source-text";
import { settleProjectScriptJob, startProjectScriptJob } from "../../../lib/script/run-project-scripts";
import { createClient } from "../../../lib/supabase/server";

export const maxDuration = 300;

const createProjectSchema = z.strictObject({
  name: z.string().trim().min(1),
  visualStyleId: z.uuid(),
  aspectRatio: z.enum(["16:9", "9:16"]),
  genre: z.string().trim().min(1).optional(),
  logline: z.string().trim().min(1).optional(),
  sourceText: z.string().optional(),
});

const raisedMessages = {
  blank_name: "Enter a project name.",
  invalid_aspect_ratio: "Choose 16:9 or 9:16.",
  style_not_ready: "That visual style is not ready.",
} as const;

type RaisedCode = keyof typeof raisedMessages;

function apiError(status: number, code: string, message: string): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        timestamp: new Date().toISOString(),
        requestId: crypto.randomUUID(),
      },
    },
    { status },
  );
}

function withoutBlankOptionals(body: unknown): unknown {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return body;
  }

  const input = { ...(body as Record<string, unknown>) };
  for (const key of ["genre", "logline"]) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key];
    if (value == null || (typeof value === "string" && value.trim() === "")) {
      delete input[key];
    }
  }
  return input;
}

function validationMessage(error: z.ZodError): string {
  if (error.issues.some((issue) => issue.code === "unrecognized_keys")) {
    return "The form included a field that is not allowed.";
  }

  const fields = new Set(error.issues.map((issue) => String(issue.path[0])));
  if (fields.has("aspectRatio")) return "Choose 16:9 or 9:16.";
  if (fields.has("name")) return "Enter a project name.";
  if (fields.has("visualStyleId")) return "That visual style is not available.";
  return "Check the project fields and try again.";
}

function raisedCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "");
}

function isRaisedCode(code: string): code is RaisedCode {
  return Object.hasOwn(raisedMessages, code);
}

function mapRpcError(message: string): Response {
  const code = raisedCode(message);
  if (code === "not_authenticated") {
    return apiError(401, "unauthenticated", "You need to sign in.");
  }
  if (code === "forbidden") {
    return apiError(403, "forbidden", "That visual style is not available.");
  }
  if (isRaisedCode(code)) {
    return apiError(400, "validation", raisedMessages[code]);
  }
  return apiError(400, "validation", "That project could not be created.");
}

export async function POST(request: Request): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return apiError(
        error.status,
        publicAccessCode(error),
        accessFailureMessage(error),
      );
    }
    throw error;
  }

  if (!member.organizationId) {
    return apiError(403, "forbidden", "You are not in an organization.");
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", "The request body could not be read.");
  }

  const parsed = createProjectSchema.safeParse(withoutBlankOptionals(payload));
  if (!parsed.success) {
    return apiError(400, "validation", validationMessage(parsed.error));
  }

  const supabase = await createClient();
  const createArgs = {
    name: parsed.data.name,
    aspect_ratio: parsed.data.aspectRatio,
    visual_style_id: parsed.data.visualStyleId,
    genre: parsed.data.genre ?? null,
    logline: parsed.data.logline ?? null,
  };

  if (parsed.data.sourceText !== undefined) {
    const sourceText = parsed.data.sourceText;
    const begun = await gateSourceCreate(sourceText, {
      assertAllowed: () => assertGenerationAllowed(member.organizationId),
      createProject: async () => {
        const created = await supabase.rpc("create_project", createArgs);
        if (created.error) {
          const mapped = mapRpcError(created.error.message);
          const body = (await mapped.json()) as { error?: { message?: string } };
          return { ok: false, message: body.error?.message ?? "That project could not be created." };
        }
        if (typeof created.data !== "string" || created.data.length === 0) {
          return { ok: false, message: "That project could not be created." };
        }
        const started = await startProjectScriptJob({
          projectId: created.data,
          organizationId: member.organizationId,
          sourceText,
          supabase,
        });
        if (!started.ok) return started;
        const projectId = created.data;
        const jobId = started.jobId;
        after(async () => {
          await settleProjectScriptJob({
            jobId,
            projectId,
            organizationId: member.organizationId,
            supabase,
          });
        });
        return { ok: true, id: projectId };
      },
    });
    if (!begun.ok) return apiError(begun.status, "validation", begun.message);
    return Response.json({ id: begun.id }, { status: 201 });
  }

  const created = await supabase.rpc("create_project", createArgs);

  if (created.error) {
    return mapRpcError(created.error.message);
  }

  if (typeof created.data !== "string" || created.data.length === 0) {
    return apiError(400, "validation", "That project could not be created.");
  }

  return Response.json({ id: created.data }, { status: 201 });
}
