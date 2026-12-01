import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import type { BannedWord } from "../../../../lib/domain/banned-word";
import type { MemberRole, ThemeChoice } from "../../../../lib/domain/organization";
import type { VisualStyle } from "../../../../lib/domain/project";
import { isThemeChoice } from "../../../../lib/settings/theme";
import { createClient } from "../../../../lib/supabase/server";
import { AddBannedWordForm } from "./add-banned-word-form";
import { AddVisualStyleForm } from "./add-visual-style-form";
import { CreateOrganizationForm } from "./create-organization-form";
import { EditVisualStyleForm } from "./edit-visual-style-form";
import { InviteMemberForm } from "./invite-member-form";
import { MoveVisualStyleForm } from "./move-visual-style-form";
import { RemoveBannedWordForm } from "./remove-banned-word-form";
import { RemoveMemberForm } from "./remove-member-form";
import { RetireVisualStyleForm } from "./retire-visual-style-form";
import { ThemeForm } from "./theme-form";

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
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading settings…</p>}>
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
    .select("organization_id, user_id, role, theme")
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
    theme: string;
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

  if (!isThemeChoice(membership.theme)) {
    return (
      <SettingsShell>
        <p role="alert" className="text-sm">
          Your membership could not be loaded.
        </p>
      </SettingsShell>
    );
  }

  const theme: ThemeChoice = membership.theme;

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("id, name, concurrency_cap")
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

  const [listed, stylesResult, wordsResult] = await Promise.all([
    supabase.rpc("list_members"),
    supabase
      .from("visual_styles")
      .select("id, organization_id, name, prompt_fragment, position, retired_at")
      .eq("organization_id", membership.organization_id),
    supabase
      .from("banned_words")
      .select("id, organization_id, word, replacement")
      .eq("organization_id", membership.organization_id)
      .order("word"),
  ]);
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

  const styleRows = (stylesResult.data ?? []) as Array<{
    id: string;
    organization_id: string;
    name: string;
    prompt_fragment: string;
    position: number | null;
    retired_at: string | null;
  }>;
  const styles: VisualStyle[] = styleRows.flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.name !== "string") return [];
    if (typeof row.prompt_fragment !== "string") return [];
    return [
      {
        id: row.id,
        organizationId: row.organization_id,
        name: row.name,
        promptFragment: row.prompt_fragment,
        position: typeof row.position === "number" ? row.position : null,
        retiredAt: row.retired_at,
      },
    ];
  });
  const activeStyles = styles
    .filter((style) => style.retiredAt === null)
    .sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
  const retiredStyles = styles
    .filter((style) => style.retiredAt !== null)
    .sort((left, right) => left.name.localeCompare(right.name));

  const wordRows = (wordsResult.data ?? []) as Array<{
    id: string;
    organization_id: string;
    word: string;
    replacement: string | null;
  }>;
  const bannedWords: BannedWord[] = wordRows.flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.word !== "string") return [];
    return [
      {
        id: row.id,
        organizationId: row.organization_id,
        word: row.word,
        replacement: row.replacement,
      },
    ];
  });

  const isOwner = membership.role === "owner";

  return (
    <SettingsShell>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">{organization.name}</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Your role is {membership.role}.
        </p>
        <p className="text-sm">Concurrency cap {organization.concurrency_cap}</p>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-medium">People</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Share one studio with your organization.
          </p>
        </div>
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

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Theme</h2>
        <ThemeForm theme={theme} />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Visual styles</h2>
        {stylesResult.error ? (
          <p role="alert" className="text-sm">
            Visual styles could not be loaded.
          </p>
        ) : styles.length === 0 ? (
          <p className="text-sm">No visual styles yet.</p>
        ) : (
          <ul className="flex flex-col gap-6">
            {activeStyles.map((style) => (
              <li
                key={style.id}
                className="flex flex-col gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800"
              >
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium">{style.name}</p>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    {style.promptFragment}
                  </p>
                </div>
                {isOwner ? (
                  <div className="flex flex-col gap-3">
                    <EditVisualStyleForm
                      styleId={style.id}
                      name={style.name}
                      promptFragment={style.promptFragment}
                    />
                    <div className="flex flex-wrap gap-2">
                      <MoveVisualStyleForm styleId={style.id} direction="up" />
                      <MoveVisualStyleForm styleId={style.id} direction="down" />
                      <RetireVisualStyleForm styleId={style.id} name={style.name} />
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
            {retiredStyles.map((style) => (
              <li
                key={style.id}
                className="flex flex-col gap-1 border-b border-zinc-200 pb-4 dark:border-zinc-800"
              >
                <p className="text-sm font-medium">{style.name}</p>
                <p className="text-sm">Retired</p>
              </li>
            ))}
          </ul>
        )}
        {isOwner ? <AddVisualStyleForm /> : null}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Banned words</h2>
        {wordsResult.error ? (
          <p role="alert" className="text-sm">
            Banned words could not be loaded.
          </p>
        ) : bannedWords.length === 0 ? (
          <p className="text-sm">No banned words yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {bannedWords.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 py-3 dark:border-zinc-800"
              >
                <span className="text-sm">
                  {entry.word}{" "}
                  <span className="text-zinc-600 dark:text-zinc-400">
                    {entry.replacement ?? "No replacement"}
                  </span>
                </span>
                {isOwner ? <RemoveBannedWordForm wordId={entry.id} /> : null}
              </li>
            ))}
          </ul>
        )}
        {isOwner ? <AddBannedWordForm /> : null}
      </section>
    </SettingsShell>
  );
}

function SettingsShell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      {children}
    </main>
  );
}
