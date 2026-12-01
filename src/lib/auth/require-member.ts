import type { MemberRole } from "../domain/organization";
import { createClient } from "../supabase/server";

export class ApiError extends Error {
  readonly code: "unauthenticated" | "forbidden";
  readonly status: 401 | 403;

  constructor(code: "unauthenticated" | "forbidden", status: 401 | 403) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

function isMemberRole(role: string): role is MemberRole {
  return role === "owner" || role === "member";
}

export async function requireMember(): Promise<{
  userId: string;
  organizationId: string;
  role: MemberRole;
}> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    throw new ApiError("unauthenticated", 401);
  }

  const { data: rows, error } = await supabase
    .from("memberships")
    .select("organization_id, user_id, role")
    .eq("user_id", data.user.id);

  if (error || !rows || rows.length !== 1) {
    throw new ApiError("forbidden", 403);
  }

  const row = rows[0] as {
    organization_id: string;
    user_id: string;
    role: string;
  };

  if (!isMemberRole(row.role) || row.user_id !== data.user.id) {
    throw new ApiError("forbidden", 403);
  }

  return {
    userId: row.user_id,
    organizationId: row.organization_id,
    role: row.role,
  };
}
