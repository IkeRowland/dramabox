import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import type { MemberRole } from "../../../lib/domain/organization";
import { createClient } from "../../../lib/supabase/server";
import { CreateOrganizationForm } from "./create-organization-form";
import { InviteMemberForm } from "./invite-member-form";
import { RemoveMemberForm } from "./remove-member-form";

type ListedMember = {
  userId: string;
  role: MemberRole;
  email: string;
};

function isMemberRole(role: string): role is MemberRole {
  return role === "owner" || role === "member";
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading members…</p>}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const { data: membershipRows, error: membershipError } = await supabase
    .from("memberships")
    .select("organization_id, user_id, role")
    .eq("user_id", data.user.id);

  if (membershipError) {
    return (
      <SettingsShell>
        <p role="alert" className="text-sm">
          Your membership could not be loaded.
        </p>
      </SettingsShell>
    );
  }

  const memberships = (membershipRows ?? []) as Array<{
    organization_id: string;
    user_id: string;
    role: string;
  }>;

  if (memberships.length === 0) {
    return (
      <SettingsShell>
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h2 className="text-lg font-medium">Create an organization</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              You are not in an organization yet. Create one to become its owner.
            </p>
          </div>
          <CreateOrganizationForm />
        </section>
      </SettingsShell>
    );
  }

  if (memberships.length > 1) {
    return (
      <SettingsShell>
        <p role="alert" className="text-sm">
          You cannot open members for this account.
        </p>
      </SettingsShell>
    );
  }

  const membership = memberships[0];
  if (!isMemberRole(membership.role)) {
    return (
      <SettingsShell>
        <p role="alert" className="text-sm">
          Your role is not recognized.
        </p>
      </SettingsShell>
    );
  }

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("id, name")
    .eq("id", membership.organization_id)
    .maybeSingle();

  if (organizationError || !organization) {
    return (
      <SettingsShell>
        <p role="alert" className="text-sm">
          This organization could not be loaded.
        </p>
      </SettingsShell>
    );
  }

  const listed = await supabase.rpc("list_members");
  const rows = (listed.data ?? []) as Array<{
    user_id: string;
    role: string;
    email: string | null;
  }>;
  const members: ListedMember[] = rows.flatMap((row) => {
    if (!isMemberRole(row.role) || typeof row.user_id !== "string") return [];
    return [
      {
        userId: row.user_id,
        role: row.role,
        email: row.email ?? "No email on this account",
      },
    ];
  });
  members.sort((left, right) => {
    if (left.role !== right.role) return left.role === "owner" ? -1 : 1;
    return left.email.localeCompare(right.email);
  });

  const isOwner = membership.role === "owner";

  return (
    <SettingsShell>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">{organization.name}</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Your role is {membership.role}.
        </p>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">People</h2>
        {listed.error ? (
          <p role="alert" className="text-sm">
            The member list could not be loaded.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {members.map((member) => (
              <li
                key={member.userId}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 py-3 dark:border-zinc-800"
              >
                <span className="text-sm">
                  {member.email}{" "}
                  <span className="text-zinc-600 dark:text-zinc-400">
                    ({member.role})
                  </span>
                </span>
                {isOwner && member.role === "member" ? (
                  <RemoveMemberForm userId={member.userId} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {isOwner ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Invite a member</h3>
            <InviteMemberForm />
          </div>
        ) : null}
      </section>
    </SettingsShell>
  );
}

function SettingsShell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Share one studio with your organization.
        </p>
      </div>
      {children}
    </main>
  );
}
