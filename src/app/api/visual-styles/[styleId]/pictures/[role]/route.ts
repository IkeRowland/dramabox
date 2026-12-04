import { z } from "zod";
import {
  accessFailureMessage,
  ApiError,
  requireMember,
} from "../../../../../../lib/auth/require-member";
import { createAdminClient } from "../../../../../../lib/supabase/admin";

const paramsSchema = z.strictObject({
  styleId: z.uuid(),
  role: z.enum(["style", "light", "camera"]),
});

function failure(status: number, message: string): Response {
  return Response.json(
    {
      error: {
        code: status === 401 ? "unauthenticated" : "forbidden",
        message,
        timestamp: new Date().toISOString(),
        requestId: crypto.randomUUID(),
      },
    },
    { status },
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ styleId: string; role: string }> },
): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return failure(error.status, accessFailureMessage(error));
    }
    throw error;
  }

  if (!member.organizationId) {
    return failure(403, "You are not in an organization.");
  }

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return failure(404, "That picture could not be loaded.");
  }

  try {
    const admin = createAdminClient();
    const row = await admin
      .from("visual_style_references")
      .select("organization_id, storage_path, origin, role")
      .eq("style_id", parsed.data.styleId)
      .eq("role", parsed.data.role)
      .eq("origin", "generated")
      .maybeSingle();

    const stored = row.data as { organization_id?: string; storage_path?: string | null } | null;
    if (
      row.error ||
      !stored ||
      stored.organization_id !== member.organizationId ||
      typeof stored.storage_path !== "string" ||
      stored.storage_path.trim() === ""
    ) {
      return failure(404, "That picture could not be loaded.");
    }

    const downloaded = await admin.storage.from("style-references").download(stored.storage_path);
    if (downloaded.error || !downloaded.data) {
      return failure(404, "That picture could not be loaded.");
    }

    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": downloaded.data.type || "image/png",
        "cache-control": "private, no-store",
      },
    });
  } catch {
    return failure(404, "That picture could not be loaded.");
  }
}
