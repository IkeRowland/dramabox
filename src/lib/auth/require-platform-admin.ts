import { ApiError } from "./require-member";
import { createClient } from "../supabase/server";

export async function requirePlatformAdmin(): Promise<{
  userId: string;
  email: string;
}> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    throw new ApiError("unauthenticated", 401);
  }

  const { data: allowed, error } = await supabase.rpc("is_platform_admin");
  if (error || allowed !== true) {
    throw new ApiError("forbidden", 403);
  }

  return {
    userId: data.user.id,
    email: data.user.email ?? "",
  };
}

export async function hasPlatformAdminGrant(): Promise<boolean> {
  try {
    await requirePlatformAdmin();
    return true;
  } catch (error) {
    if (error instanceof ApiError) return false;
    throw error;
  }
}
