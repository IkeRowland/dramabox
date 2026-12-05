"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import { storeCheckedOrganizationGrokKey, storeCheckedOrganizationGrokManagementKey } from "../../../../lib/organizations/grok-key";
import { createClient } from "../../../../lib/supabase/server";

const saveSchema = z.strictObject({
  grokKey: z.string(),
});

export type GrokKeyActionState = {
  message: string;
} | null;

function failure(error: unknown): string {
  if (error instanceof ApiError && error.code === "unauthenticated") {
    return "You need to sign in.";
  }
  if (error instanceof ApiError && error.code === "suspended") {
    return error.message;
  }
  return "You are not the owner.";
}

function rpcMessage(error: { message: string }): string {
  const code = error.message;
  if (code.includes("not_authenticated")) return "You need to sign in.";
  if (code.includes("not_owner")) return "You are not the owner.";
  if (code.includes("missing_key")) return "There is no Grok key to remove.";
  if (code.includes("invalid_suffix") || code.includes("invalid_secret")) {
    return "That key could not be saved.";
  }
  return "That action could not be completed.";
}

async function owner(): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const member = await requireMember();
    if (member.role !== "owner") return { ok: false, message: "You are not the owner." };
    return { ok: true };
  } catch (error) {
    return { ok: false, message: failure(error) };
  }
}

function readGrokKey(formData: FormData): { ok: true; grokKey: string } | { ok: false; message: string } {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    input[key] = value;
  }
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "The form included a field that is not allowed." };
  return { ok: true, grokKey: parsed.data.grokKey };
}

export async function saveOrganizationGrokKey(
  _previous: GrokKeyActionState,
  formData: FormData,
): Promise<GrokKeyActionState> {
  const signedIn = await owner();
  if (!signedIn.ok) return { message: signedIn.message };

  const parsed = readGrokKey(formData);
  if (!parsed.ok) return { message: parsed.message };
  if (parsed.grokKey.trim() === "") return null;

  const supabase = await createClient();
  try {
    const stored = await storeCheckedOrganizationGrokKey({
      secret: parsed.grokKey,
      replace: async (ciphertext, suffix) => {
        const { error } = await supabase.rpc("replace_organization_grok_key", {
          secret_ciphertext: ciphertext,
          secret_suffix: suffix,
        });
        if (error) throw error;
      },
    });
    if (!stored.ok) return { message: stored.message };
  } catch (error) {
    if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
      return { message: rpcMessage({ message: error.message }) };
    }
    return { message: "That action could not be completed." };
  }

  revalidatePath("/settings");
  revalidatePath("/admin/accounts", "layout");
  return null;
}

const managementSchema = z.strictObject({
  managementKey: z.string(),
});

function readManagementKey(formData: FormData): { ok: true; managementKey: string } | { ok: false; message: string } {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    input[key] = value;
  }
  const parsed = managementSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "The form included a field that is not allowed." };
  return { ok: true, managementKey: parsed.data.managementKey };
}

export async function saveOrganizationGrokManagementKey(
  _previous: GrokKeyActionState,
  formData: FormData,
): Promise<GrokKeyActionState> {
  const signedIn = await owner();
  if (!signedIn.ok) return { message: signedIn.message };

  const parsed = readManagementKey(formData);
  if (!parsed.ok) return { message: parsed.message };
  if (parsed.managementKey.trim() === "") return { message: "Paste a key." };

  const supabase = await createClient();
  try {
    const stored = await storeCheckedOrganizationGrokManagementKey({
      secret: parsed.managementKey,
      replace: async (ciphertext, suffix) => {
        const { error } = await supabase.rpc("replace_organization_grok_management_key", {
          secret_ciphertext: ciphertext,
          secret_suffix: suffix,
        });
        if (error) throw error;
      },
    });
    if (!stored.ok) return { message: stored.message };
  } catch (error) {
    if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
      return { message: rpcMessage({ message: error.message }) };
    }
    return { message: "That action could not be completed." };
  }

  revalidatePath("/settings");
  return null;
}

export async function removeOrganizationGrokKey(): Promise<GrokKeyActionState> {
  const signedIn = await owner();
  if (!signedIn.ok) return { message: signedIn.message };

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_organization_grok_key");
  if (error) return { message: rpcMessage(error) };

  revalidatePath("/settings");
  revalidatePath("/admin/accounts", "layout");
  return null;
}
