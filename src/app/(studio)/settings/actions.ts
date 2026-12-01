"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember } from "../../../lib/auth/require-member";
import { createClient } from "../../../lib/supabase/server";

const createOrganizationSchema = z.strictObject({
  name: z.string().trim().min(1),
});

const inviteMemberSchema = z.strictObject({
  email: z.email(),
});

const removeMemberSchema = z.strictObject({
  userId: z.uuid(),
});

export type SettingsActionState = {
  message: string;
} | null;

function unrecognized(error: z.ZodError): boolean {
  return error.issues.some((issue) => issue.code === "unrecognized_keys");
}

function readForm<T extends z.ZodType>(
  formData: FormData,
  schema: T,
): { ok: true; data: z.infer<T> } | { ok: false; error: z.ZodError } {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    input[key] = value;
  }

  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error };
  }
  return { ok: true, data: parsed.data };
}

function mapOrganizationError(message: string): string {
  const code = message.trim();
  if (code === "no_account") {
    return "There is no account for that email.";
  }
  if (code === "already_in_organization") {
    return "That account already belongs to an organization.";
  }
  if (code === "not_owner") {
    return "You are not the owner.";
  }
  if (code === "target_is_owner") {
    return "The target is the owner.";
  }
  if (code === "blank_name") {
    return "Enter an organization name.";
  }
  if (code === "not_authenticated") {
    return "You need to sign in.";
  }
  return "That action could not be completed.";
}

function memberFailure(error: unknown): string {
  if (error instanceof ApiError && error.code === "unauthenticated") {
    return "You need to sign in.";
  }
  return "You are not the owner.";
}

export async function createOrganization(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, createOrganizationSchema);
  if (!parsed.ok) {
    if (unrecognized(parsed.error)) {
      return { message: "The form included a field that is not allowed." };
    }
    return { message: "Enter an organization name." };
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    return { message: "You need to sign in." };
  }

  const { error } = await supabase.rpc("create_organization", {
    name: parsed.data.name,
  });
  if (error) {
    return { message: mapOrganizationError(error.message) };
  }

  revalidatePath("/settings");
  return null;
}

export async function inviteMember(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, inviteMemberSchema);
  if (!parsed.ok) {
    if (unrecognized(parsed.error)) {
      return { message: "The form included a field that is not allowed." };
    }
    return { message: "Enter a valid email address." };
  }

  try {
    const member = await requireMember();
    if (member.role !== "owner") {
      return { message: "You are not the owner." };
    }
  } catch (error) {
    return { message: memberFailure(error) };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("invite_member", {
    member_email: parsed.data.email,
  });
  if (error) {
    return { message: mapOrganizationError(error.message) };
  }

  revalidatePath("/settings");
  return null;
}

export async function removeMember(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, removeMemberSchema);
  if (!parsed.ok) {
    if (unrecognized(parsed.error)) {
      return { message: "The form included a field that is not allowed." };
    }
    return { message: "That member could not be removed." };
  }

  try {
    const member = await requireMember();
    if (member.role !== "owner") {
      return { message: "You are not the owner." };
    }
  } catch (error) {
    return { message: memberFailure(error) };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_member", {
    member_user_id: parsed.data.userId,
  });
  if (error) {
    return { message: mapOrganizationError(error.message) };
  }

  revalidatePath("/settings");
  return null;
}
