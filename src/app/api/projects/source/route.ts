import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../lib/auth/require-member";
import { extractProjectSource } from "../../../../lib/projects/extract-source";
import { noTextMessage } from "../../../../lib/projects/source-text";

export const maxDuration = 60;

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

export async function POST(request: Request): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return apiError(error.status, publicAccessCode(error), accessFailureMessage(error));
    }
    throw error;
  }

  if (!member.organizationId) {
    return apiError(403, "forbidden", "You are not in an organization.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError(400, "validation", noTextMessage);
  }

  const file = form.get("file");
  if (!(file instanceof File)) return apiError(400, "validation", noTextMessage);

  const extracted = await extractProjectSource(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!extracted.ok) return apiError(400, "validation", extracted.message);
  return Response.json({ text: extracted.text });
}
