import type { MemberRole } from "../domain/organization";
import { createClient } from "../supabase/server";

export const suspendedAccountCopy =
  "This account is suspended. Your sign-in stays valid, and the studio stays closed. New jobs are refused.";

export class ApiError extends Error {
  readonly code: "unauthenticated" | "forbidden" | "suspended";
  readonly status: 401 | 403;

  constructor(code: "unauthenticated" | "forbidden" | "suspended", status: 401 | 403) {
    super(code === "suspended" ? suspendedAccountCopy : code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function publicAccessCode(error: ApiError): "unauthenticated" | "forbidden" {
  if (error.code === "unauthenticated") return "unauthenticated";
  return "forbidden";
}

export function accessFailureMessage(error: ApiError): string {
  if (error.code === "unauthenticated") return "You need to sign in.";
  if (error.code === "suspended") return error.message;
  return "You are not in an organization.";
}

function isMemberRole(role: string): role is MemberRole {
  return role === "owner" || role === "member";
}

type SuspensionClient = {
  rpc: (fn: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function assertCallerActive(supabase: SuspensionClient): Promise<void> {
  const suspension = await supabase.rpc("caller_is_suspended");
  if (suspension.error) {
    throw new ApiError("forbidden", 403);
  }
  if (suspension.data === true) {
    throw new ApiError("suspended", 403);
  }
}

export async function callerIsSuspended(): Promise<boolean> {
  const supabase = await createClient();
  const suspension = await supabase.rpc("caller_is_suspended");
  if (suspension.error) {
    throw new ApiError("forbidden", 403);
  }
  return suspension.data === true;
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

  await assertCallerActive(supabase);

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
