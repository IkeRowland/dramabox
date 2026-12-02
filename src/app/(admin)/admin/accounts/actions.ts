"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  AccountStoreError,
  restoreOrganization,
  restoreUser,
  setMembershipRole,
  suspendOrganization,
  suspendUser,
} from "../../../../lib/accounts/store";
import { accessFailureMessage, ApiError, publicAccessCode } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";

export type AccessActionState = {
  message: string;
} | null;

const actionSchema = z.strictObject({
  confirm: z.literal("yes"),
  intent: z.enum([
    "suspend-user",
    "restore-user",
    "suspend-organization",
    "restore-organization",
    "set-role",
  ]),
  userId: z.uuid().optional(),
  organizationId: z.uuid().optional(),
  role: z.enum(["owner", "member"]).optional(),
});

function failure(error: unknown): AccessActionState {
  if (error instanceof ApiError) return { message: accessFailureMessage(error) };
  if (error instanceof AccountStoreError) return { message: storeMessage(error.code) };
  return { message: "That action could not be completed." };
}

function storeMessage(code: string): string {
  if (code === "not_platform_admin") return "You are not a super admin.";
  if (code === "no_account") return "That account could not be found.";
  if (code === "no_organization") return "That organization could not be found.";
  if (code === "already_suspended") return "That record is already suspended.";
  if (code === "not_suspended") return "That record is not suspended.";
  if (code === "organization_needs_owner") {
    return "That change would leave the organization with no owner.";
  }
  if (code === "already_in_organization") {
    return "That account already belongs to an organization.";
  }
  if (code === "not_a_member") return "That account is not a member of this organization.";
  if (code === "role_unchanged") return "That membership already has this role.";
  if (code === "invalid_role") return "Choose owner or member.";
  return "That action could not be completed.";
}

function readFields(formData: FormData): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && value !== "") fields[key] = value;
  }
  return fields;
}

export async function applyAccessAction(
  _previous: AccessActionState,
  formData: FormData,
): Promise<AccessActionState> {
  try {
    await requirePlatformAdmin();
  } catch (error) {
    if (error instanceof ApiError && error.code === "suspended") {
      return { message: accessFailureMessage(error) };
    }
    if (error instanceof ApiError) {
      return {
        message:
          publicAccessCode(error) === "unauthenticated"
            ? "You need to sign in."
            : "You are not a super admin.",
      };
    }
    return { message: "That action could not be completed." };
  }

  const parsed = actionSchema.safeParse(readFields(formData));
  if (!parsed.success || parsed.data.confirm !== "yes") {
    return { message: "Confirm this action in the page before it runs." };
  }

  const { intent, userId, organizationId, role } = parsed.data;

  try {
    if (intent === "suspend-user") {
      if (!userId) return { message: "That account could not be found." };
      await suspendUser(userId);
      revalidatePath("/admin/accounts");
      revalidatePath(`/admin/accounts/users/${userId}`);
      return { message: "Suspended the account. Their sign-in stays valid, and the studio is closed." };
    }

    if (intent === "restore-user") {
      if (!userId) return { message: "That account could not be found." };
      await restoreUser(userId);
      revalidatePath("/admin/accounts");
      revalidatePath(`/admin/accounts/users/${userId}`);
      return { message: "Restored the account. Their sign-in can open the studio again." };
    }

    if (intent === "suspend-organization") {
      if (!organizationId) return { message: "That organization could not be found." };
      await suspendOrganization(organizationId);
      revalidatePath("/admin/accounts");
      revalidatePath(`/admin/accounts/organizations/${organizationId}`);
      return {
        message: "Suspended the organization. New jobs and checkout are refused. Sign-in is unchanged.",
      };
    }

    if (intent === "restore-organization") {
      if (!organizationId) return { message: "That organization could not be found." };
      await restoreOrganization(organizationId);
      revalidatePath("/admin/accounts");
      revalidatePath(`/admin/accounts/organizations/${organizationId}`);
      return {
        message: "Restored the organization. New jobs and checkout are accepted again. Sign-in is unchanged.",
      };
    }

    if (!userId || !organizationId || !role) {
      return { message: "That membership could not be changed." };
    }
    await setMembershipRole(userId, organizationId, role);
    revalidatePath("/admin/accounts");
    revalidatePath(`/admin/accounts/users/${userId}`);
    revalidatePath(`/admin/accounts/organizations/${organizationId}`);
    return {
      message: `Changed the membership to ${role}. Sign-in is unchanged, and no job was started or cancelled.`,
    };
  } catch (error) {
    return failure(error);
  }
}
