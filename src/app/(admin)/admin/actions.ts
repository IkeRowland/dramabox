"use server";

import { revalidatePath } from "next/cache";
import { ApiError } from "../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../lib/auth/require-platform-admin";
import { OperationsStoreError, setLiveGenerationPaused } from "../../../lib/operations/store";

export type LiveGenerationState = {
  message: string;
} | null;

function readText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function setLiveGeneration(
  _previous: LiveGenerationState,
  formData: FormData,
): Promise<LiveGenerationState> {
  try {
    await requirePlatformAdmin();
    const paused = readText(formData, "paused") === "true";
    await setLiveGenerationPaused(paused);
  } catch (error) {
    if (error instanceof ApiError && error.code === "unauthenticated") {
      return { message: "You need to sign in." };
    }
    if (error instanceof ApiError || (error instanceof OperationsStoreError && error.code === "not_platform_admin")) {
      return { message: "You are not a super admin." };
    }
    return { message: "Live generation could not be updated." };
  }

  revalidatePath("/admin");
  return null;
}
