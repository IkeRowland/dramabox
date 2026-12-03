import { z } from "zod";
import { ApiError } from "../../../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../../../lib/auth/require-platform-admin";
import { organizationExportCsv } from "../../../../../../lib/operations/csv";
import { exportOrganizationRecords, OperationsStoreError } from "../../../../../../lib/operations/store";

function failure(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ organizationId: string }> },
): Promise<Response> {
  try {
    await requirePlatformAdmin();
  } catch (error) {
    if (error instanceof ApiError && error.code === "unauthenticated") {
      return failure(401, "You need to sign in.");
    }
    return failure(403, "You are not a super admin.");
  }

  const { organizationId } = await context.params;
  if (!z.uuid().safeParse(organizationId).success) {
    return failure(404, "That organization could not be found.");
  }

  try {
    const records = await exportOrganizationRecords(organizationId);
    const csv = organizationExportCsv(records);
    return new Response(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="organization-${records.organizationId}.csv"`,
      },
    });
  } catch (error) {
    if (error instanceof OperationsStoreError && error.code === "no_organization") {
      return failure(404, "That organization could not be found.");
    }
    if (error instanceof OperationsStoreError && error.code === "not_platform_admin") {
      return failure(403, "You are not a super admin.");
    }
    return failure(400, "That export could not be completed.");
  }
}
