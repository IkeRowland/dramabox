import { z } from "zod";
import { createClient } from "../supabase/server";

export class AccountStoreError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "AccountStoreError";
    this.code = code;
  }
}

const knownErrors = [
  "not_authenticated",
  "not_platform_admin",
  "no_account",
  "no_organization",
  "already_suspended",
  "not_suspended",
  "organization_needs_owner",
  "already_in_organization",
  "not_a_member",
  "role_unchanged",
  "invalid_role",
  "missing_target",
  "query_too_long",
] as const;

const amount = z.union([z.string(), z.number()]).transform((value) => String(value));

const directorySchema = z.object({
  query: z.string(),
  page: z.number().int(),
  pageSize: z.number().int(),
  users: z.object({
    total: z.number().int(),
    rows: z.array(
      z.object({
        userId: z.uuid(),
        email: z.string(),
        suspended: z.boolean(),
      }),
    ),
  }),
  organizations: z.object({
    total: z.number().int(),
    rows: z.array(
      z.object({
        organizationId: z.uuid(),
        name: z.string(),
        suspended: z.boolean(),
      }),
    ),
  }),
});

const membershipSchema = z.object({
  organizationId: z.uuid(),
  name: z.string(),
  role: z.enum(["owner", "member"]),
});

const userAccountSchema = z.object({
  userId: z.uuid(),
  email: z.string(),
  suspendedAt: z.string().nullable(),
  organizations: z.array(membershipSchema),
});

const personSchema = z.object({
  userId: z.uuid(),
  email: z.string(),
});

const memberSchema = personSchema.extend({
  role: z.enum(["owner", "member"]),
});

const organizationAccountSchema = z.object({
  organizationId: z.uuid(),
  name: z.string(),
  suspendedAt: z.string().nullable(),
  concurrencyCap: z.number().int(),
  projectCount: z.number().int(),
  sandboxBalance: amount,
  liveBalance: amount,
  owners: z.array(personSchema),
  members: z.array(memberSchema),
});

export type AccountDirectory = z.infer<typeof directorySchema>;
export type UserAccount = z.infer<typeof userAccountSchema>;
export type OrganizationAccount = z.infer<typeof organizationAccountSchema>;

function raiseRpc(error: { message: string } | null): void {
  if (!error) return;
  for (const code of knownErrors) {
    if (error.message.includes(code)) throw new AccountStoreError(code);
  }
  throw new AccountStoreError("failed");
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AccountStoreError("failed");
  return parsed.data;
}

export async function searchAccounts(query: string, page: number): Promise<AccountDirectory> {
  const supabase = await createClient();
  const result = await supabase.rpc("search_accounts", { query, page });
  raiseRpc(result.error);
  return parse(directorySchema, result.data);
}

export async function readUserAccount(targetUserId: string): Promise<UserAccount> {
  const supabase = await createClient();
  const result = await supabase.rpc("read_user_account", { target_user_id: targetUserId });
  raiseRpc(result.error);
  return parse(userAccountSchema, result.data);
}

export async function readOrganizationAccount(
  targetOrganizationId: string,
): Promise<OrganizationAccount> {
  const supabase = await createClient();
  const result = await supabase.rpc("read_organization_account", {
    target_organization_id: targetOrganizationId,
  });
  raiseRpc(result.error);
  return parse(organizationAccountSchema, result.data);
}

export async function suspendUser(targetUserId: string): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("suspend_user", { target_user_id: targetUserId });
  raiseRpc(result.error);
}

export async function restoreUser(targetUserId: string): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("restore_user", { target_user_id: targetUserId });
  raiseRpc(result.error);
}

export async function suspendOrganization(targetOrganizationId: string): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("suspend_organization", {
    target_organization_id: targetOrganizationId,
  });
  raiseRpc(result.error);
}

export async function restoreOrganization(targetOrganizationId: string): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("restore_organization", {
    target_organization_id: targetOrganizationId,
  });
  raiseRpc(result.error);
}

export async function setMembershipRole(
  targetUserId: string,
  organizationId: string,
  role: "owner" | "member",
): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("set_membership_role", {
    target_user_id: targetUserId,
    target_organization_id: organizationId,
    next_role: role,
  });
  raiseRpc(result.error);
}
