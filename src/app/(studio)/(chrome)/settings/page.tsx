import { Suspense } from "react";
import { redirect } from "next/navigation";
import { GrokBalanceLabel } from "../../../../components/studio/GrokBalanceLabel";
import { PlanSection } from "../../../../components/settings/PlanSection";
import { SettingsCard, SettingsChrome } from "../../../../components/settings/SettingsChrome";
import { readBillingSettings, readOpenPlanGrant, readOwnSubscription } from "../../../../lib/billing/store";
import type { BannedWord } from "../../../../lib/domain/banned-word";
import type { PromptPack } from "../../../../lib/domain/prompt-pack";
import type { MemberRole, ThemeChoice } from "../../../../lib/domain/organization";
import type { VisualStyle } from "../../../../lib/domain/project";
import {
  grokBalanceUnavailable,
  readOrganizationGrokBalance,
  readOrganizationGrokKeyStatus,
} from "../../../../lib/organizations/grok-key";
import { stylePictureSrc, type StyleRole } from "../../../../lib/projects/launcher";
import { favoritesForOrganization } from "../../../../lib/assets/favorites";
import { settingsSection } from "../../../../lib/settings/chrome";
import { isThemeChoice } from "../../../../lib/settings/theme";
import {
  AccountStatusUnavailable,
  SuspendedAccount,
} from "../../../../components/studio/SuspendedAccount";
import { ApiError, callerIsSuspended } from "../../../../lib/auth/require-member";
import { createClient } from "../../../../lib/supabase/server";
import { AddBannedWordForm } from "./add-banned-word-form";
import { AddPromptPackForm } from "./add-prompt-pack-form";
import { DeletePromptPackForm } from "./delete-prompt-pack-form";
import { EditPromptPackForm } from "./edit-prompt-pack-form";
import { AddVisualStyleForm } from "./add-visual-style-form";
import { CreateOrganizationForm } from "./create-organization-form";
import { InviteMemberForm } from "./invite-member-form";
import { RemoveBannedWordForm } from "./remove-banned-word-form";
import { RemoveMemberForm } from "./remove-member-form";
import { VisualStyleCard } from "./visual-style-card";
import { GrokKeyForm, ManagementKeyForm, RemoveGrokKeyButton } from "./grok-key-form";
import { ThemeForm } from "./theme-form";

type ListedMember = {
  userId: string;
  role: MemberRole;
  email: string;
};

type StyleReferenceRow = {
  id: string;
  styleId: string;
  origin: string;
  kind: string;
  role: string;
  takeNote: string;
  leaveNote: string;
  rightsConfirmed: boolean;
  sourceUrl: string | null;
};

const pictureRoles: StyleRole[] = ["style", "light", "camera"];

function isMemberRole(role: string): role is MemberRole {
  return role === "owner" || role === "member";
}

const planNotices: Record<string, string> = {
  not_owner: "Only the owner can start checkout.",
  price_unset: "The monthly price is not set yet.",
  already_active: "This organization already has an active plan.",
  paystack: "Paystack could not start the checkout.",
  paystack_not_configured: "Paystack is not configured.",
  cancelled: "The next charge is off. Access lasts until the period ends.",
  cancel_failed: "The next charge could not be turned off.",
  no_subscription: "There is no subscription to cancel.",
  no_email: "This account has no email for checkout.",
  invalid_interval: "Choose monthly or annual.",
  organization_suspended: "This organization is suspended.",
  account_suspended: "This account is suspended.",
  unauthenticated: "You need to sign in.",
  forbidden: "You cannot change this plan.",
};

export default function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string | string[] }>;
}) {
  return (
    <Suspense
      fallback={
        <SettingsChrome>
          <p className="text-sm text-text-muted">Loading settings…</p>
        </SettingsChrome>
      }
    >
      <SettingsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SettingsContent({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string | string[] }>;
}) {
  const planQuery = await searchParams;
  const planCode = Array.isArray(planQuery.plan) ? planQuery.plan[0] ?? "" : planQuery.plan ?? "";
  const planNotice = planNotices[planCode] ?? null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  let access: "open" | "suspended" | "unavailable" = "open";
  try {
    if (await callerIsSuspended()) access = "suspended";
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    access = "unavailable";
  }
  if (access === "suspended") return <SuspendedAccount />;
  if (access === "unavailable") return <AccountStatusUnavailable />;

  const { data: membershipRows, error: membershipError } = await supabase
    .from("memberships")
    .select("organization_id, user_id, role, theme")
    .eq("user_id", data.user.id);

  if (membershipError) {
    return (
      <SettingsChrome showNav={false}>
        <p role="alert" className="text-sm text-text">
          Your membership could not be loaded.
        </p>
      </SettingsChrome>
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
      <SettingsChrome showNav={false}>
        <SettingsCard
          title="Create an organization"
          description="You are not in an organization yet. Create one to become its owner."
        >
          <CreateOrganizationForm />
        </SettingsCard>
      </SettingsChrome>
    );
  }

  if (memberships.length > 1) {
    return (
      <SettingsChrome showNav={false}>
        <p role="alert" className="text-sm text-text">
          You cannot open members for this account.
        </p>
      </SettingsChrome>
    );
  }

  const membership = memberships[0];
  if (!isMemberRole(membership.role)) {
    return (
      <SettingsChrome showNav={false}>
        <p role="alert" className="text-sm text-text">
          Your role is not recognized.
        </p>
      </SettingsChrome>
    );
  }

  if (!isThemeChoice(membership.theme)) {
    return (
      <SettingsChrome showNav={false}>
        <p role="alert" className="text-sm text-text">
          Your membership could not be loaded.
        </p>
      </SettingsChrome>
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
      <SettingsChrome showNav={false}>
        <p role="alert" className="text-sm text-text">
          This organization could not be loaded.
        </p>
      </SettingsChrome>
    );
  }

  const [listed, stylesResult, wordsResult, packsResult, referencesResult, jobsResult, favoritesResult] =
    await Promise.all([
    supabase.rpc("list_members"),
    supabase
      .from("visual_styles")
      .select("id, organization_id, name, brief, prompt_fragment, look_line, description, position, retired_at")
      .eq("organization_id", membership.organization_id)
      .is("retired_at", null)
      .order("position"),
    supabase
      .from("banned_words")
      .select("id, organization_id, word, replacement")
      .eq("organization_id", membership.organization_id)
      .order("word"),
    supabase
      .from("prompt_packs")
      .select("id, organization_id, name, body")
      .eq("organization_id", membership.organization_id)
      .order("name")
      .order("id"),
    supabase
      .from("visual_style_references")
      .select("id, style_id, origin, kind, role, take_note, leave_note, rights_confirmed, source_url")
      .eq("organization_id", membership.organization_id),
    supabase
      .from("jobs")
      .select("visual_style_id, stage, status")
      .eq("organization_id", membership.organization_id)
      .eq("stage", "style")
      .in("status", ["queued", "running", "recoverable"]),
    supabase
      .from("favorites")
      .select("organization_id, prompt_pack_id")
      .eq("organization_id", membership.organization_id)
      .not("prompt_pack_id", "is", null),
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
    brief: string;
    prompt_fragment: string;
    look_line: string;
    description: string;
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
        brief: typeof row.brief === "string" ? row.brief : "",
        lookLine: typeof row.look_line === "string" ? row.look_line : "",
        description: typeof row.description === "string" ? row.description : "",
        promptFragment: row.prompt_fragment,
        position: typeof row.position === "number" ? row.position : null,
        retiredAt: row.retired_at,
      },
    ];
  });
  const activeStyles = styles
    .filter((style) => style.retiredAt === null)
    .sort((left, right) => (left.position ?? 0) - (right.position ?? 0));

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

  const packRows = (packsResult.data ?? []) as Array<{
    id: string;
    organization_id: string;
    name: string;
    body: string;
  }>;
  const favoritePackIds = new Set(
    favoritesResult.error
      ? []
      : favoritesForOrganization(
          ((favoritesResult.data ?? []) as Array<{ organization_id?: unknown; prompt_pack_id?: unknown }>).flatMap(
            (row) => {
              if (typeof row.organization_id !== "string" || typeof row.prompt_pack_id !== "string") return [];
              return [{ organizationId: row.organization_id, promptPackId: row.prompt_pack_id }];
            },
          ),
          membership.organization_id,
        ).map((row) => row.promptPackId),
  );
  const promptPacks: PromptPack[] = packRows.flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.name !== "string") return [];
    if (typeof row.body !== "string") return [];
    return [
      {
        id: row.id,
        organizationId: row.organization_id,
        name: row.name,
        body: row.body,
      },
    ];
  });

  const referenceRows = (referencesResult.data ?? []) as Array<{
    id: string;
    style_id: string;
    origin: string;
    kind: string;
    role: string;
    take_note: string;
    leave_note: string;
    rights_confirmed: boolean;
    source_url: string | null;
  }>;
  const references: StyleReferenceRow[] = referenceRows.flatMap((row) => {
    if (typeof row.id !== "string" || typeof row.style_id !== "string") return [];
    if (typeof row.kind !== "string" || typeof row.role !== "string") return [];
    return [
      {
        id: row.id,
        styleId: row.style_id,
        origin: row.origin,
        kind: row.kind,
        role: row.role,
        takeNote: typeof row.take_note === "string" ? row.take_note : "",
        leaveNote: typeof row.leave_note === "string" ? row.leave_note : "",
        rightsConfirmed: row.rights_confirmed === true,
        sourceUrl: typeof row.source_url === "string" ? row.source_url : null,
      },
    ];
  });
  const developing = new Set(
    ((jobsResult.data ?? []) as Array<{ visual_style_id?: string }>).flatMap((row) =>
      typeof row.visual_style_id === "string" ? [row.visual_style_id] : [],
    ),
  );

  const isOwner = membership.role === "owner";
  let monthlyAmountMinor: number | null = null;
  let planCurrency: string | null = null;
  let ownSubscription: Awaited<ReturnType<typeof readOwnSubscription>> = null;
  let openGrant: Awaited<ReturnType<typeof readOpenPlanGrant>> = null;
  let planLoadFailed = false;
  try {
    const price = await readBillingSettings();
    [ownSubscription, openGrant] = await Promise.all([
      readOwnSubscription(membership.organization_id),
      readOpenPlanGrant(membership.organization_id),
    ]);
    monthlyAmountMinor = price?.monthlyAmountMinor ?? null;
    planCurrency = price?.currency ?? null;
  } catch {
    planLoadFailed = true;
  }
  const grokStatus = await readOrganizationGrokKeyStatus(membership.organization_id);
  const grokBalance =
    grokStatus.ok && grokStatus.saved
      ? await readOrganizationGrokBalance(membership.organization_id)
      : null;
  const membersSection = settingsSection("members");
  const planSection = settingsSection("plan");
  const generalSection = settingsSection("general");
  const stylesSection = settingsSection("visual-styles");
  const wordsSection = settingsSection("banned-words");
  const packsSection = settingsSection("prompt-packs");

  return (
    <SettingsChrome>
      <SettingsCard
        id={membersSection.id}
        title={membersSection.title}
        description={membersSection.description}
      >
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-text">{organization.name}</p>
          <p className="text-sm text-text-muted">Your role is {membership.role}.</p>
          <p className="text-sm text-text">Concurrency cap {organization.concurrency_cap}</p>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-text">People</h3>
          {listed.error ? (
            <p role="alert" className="text-sm text-text">
              The member list could not be loaded.
            </p>
          ) : (
            <ul className="flex flex-col">
              {members.map((member) => (
                <li
                  key={member.userId}
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3"
                >
                  <span className="text-sm text-text">
                    {member.email} <span className="text-text-muted">({member.role})</span>
                  </span>
                  {isOwner && member.role === "member" ? (
                    <RemoveMemberForm userId={member.userId} />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
        {isOwner ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-text">Invite a member</h3>
            <InviteMemberForm />
          </div>
        ) : null}
      </SettingsCard>

      <SettingsCard id={planSection.id} title={planSection.title} description={planSection.description}>
        <PlanSection
          monthlyAmountMinor={monthlyAmountMinor}
          currency={planCurrency}
          isOwner={isOwner}
          subscription={ownSubscription}
          grant={openGrant}
          notice={planNotice}
          loadFailed={planLoadFailed}
        />
      </SettingsCard>

      <SettingsCard id="grok-key" title="Grok key" description="One key for this organization. Generation uses this key.">
        {!grokStatus.ok ? (
          <p role="alert" className="text-sm text-text">
            The Grok key could not be loaded.
          </p>
        ) : grokStatus.saved ? (
          <div className="flex flex-col gap-4">
            {grokBalance?.ok ? (
              <GrokBalanceLabel initialUsd={grokBalance.usd} variant="settings" />
            ) : grokStatus.managementSaved ? (
              <p role="alert" className="text-sm text-text">
                {grokBalanceUnavailable}
              </p>
            ) : null}
            {isOwner && !grokBalance?.ok ? <ManagementKeyForm /> : null}
            {isOwner ? (
              <RemoveGrokKeyButton />
            ) : (
              <p className="text-sm text-text-muted">Only the owner can change the Grok key.</p>
            )}
          </div>
        ) : isOwner ? (
          <GrokKeyForm />
        ) : (
          <p className="text-sm text-text-muted">Only the owner can change the Grok key.</p>
        )}
      </SettingsCard>

      <SettingsCard
        id={generalSection.id}
        title={generalSection.title}
        description={generalSection.description}
      >
        <ThemeForm theme={theme} />
      </SettingsCard>

      <SettingsCard
        id={stylesSection.id}
        title={stylesSection.title}
        description={stylesSection.description}
      >
        <ol className="list-decimal pl-5 text-sm text-text-muted">
          <li>Add a name and a short brief.</li>
          <li>Add references only if you have pictures, clips, or a link you may use. A style keeps 20 images and 3 clips.</li>
          <li>Press Develop. It writes the look, the description, three pictures, and the prompt.</li>
          <li>Edit those if they are wrong. Delete a look that no project uses.</li>
        </ol>
        {isOwner ? <AddVisualStyleForm /> : null}
        {stylesResult.error ? (
          <p role="alert" className="text-sm text-text">
            Visual styles could not be loaded.
          </p>
        ) : activeStyles.length === 0 ? (
          <p className="text-sm text-text-muted">No visual styles yet.</p>
        ) : (
          <ul className="flex flex-col gap-6">
            {activeStyles.map((style) => {
              const owned = references.filter(
                (reference) => reference.styleId === style.id && reference.origin === "owner",
              );
              const pictures = pictureRoles.flatMap((role) => {
                const generated = references.find(
                  (reference) =>
                    reference.styleId === style.id &&
                    reference.origin === "generated" &&
                    reference.role === role,
                );
                return generated ? [{ role, src: stylePictureSrc(style.id, role) }] : [];
              });
              return (
                <VisualStyleCard
                  key={style.id}
                  styleId={style.id}
                  name={style.name}
                  brief={style.brief}
                  lookLine={style.lookLine}
                  description={style.description}
                  promptFragment={style.promptFragment}
                  references={owned}
                  pictures={pictures}
                  busy={developing.has(style.id)}
                  isOwner={isOwner}
                />
              );
            })}
          </ul>
        )}
      </SettingsCard>

      <SettingsCard
        id={wordsSection.id}
        title={wordsSection.title}
        description={wordsSection.description}
      >
        {wordsResult.error ? (
          <p role="alert" className="text-sm text-text">
            Banned words could not be loaded.
          </p>
        ) : bannedWords.length === 0 ? (
          <p className="text-sm text-text-muted">No banned words yet.</p>
        ) : (
          <ul className="flex flex-col">
            {bannedWords.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3"
              >
                <span className="text-sm text-text">
                  {entry.word}{" "}
                  <span className="text-text-muted">{entry.replacement ?? "No replacement"}</span>
                </span>
                {isOwner ? <RemoveBannedWordForm wordId={entry.id} /> : null}
              </li>
            ))}
          </ul>
        )}
        {isOwner ? <AddBannedWordForm /> : null}
      </SettingsCard>

      <SettingsCard
        id={packsSection.id}
        title={packsSection.title}
        description={packsSection.description}
      >
        {packsResult.error ? (
          <p role="alert" className="text-sm text-text">
            Prompt packs could not be loaded.
          </p>
        ) : promptPacks.length === 0 ? (
          <p className="text-sm text-text-muted">No prompt packs yet.</p>
        ) : (
          <ul className="flex flex-col gap-6">
            {promptPacks.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-3 border-b border-border pb-4">
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-text">{entry.name}</p>
                  <p className="text-sm text-text">{entry.body}</p>
                </div>
                <div className="flex flex-col gap-3">
                  <EditPromptPackForm
                    packId={entry.id}
                    name={entry.name}
                    body={entry.body}
                    favorite={favoritePackIds.has(entry.id)}
                    canEdit={isOwner}
                  />
                  {isOwner ? (
                    <DeletePromptPackForm
                      packId={entry.id}
                      name={entry.name}
                      actionLabel="Delete"
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {isOwner ? <AddPromptPackForm submitLabel="Add pack" /> : null}
      </SettingsCard>
    </SettingsChrome>
  );
}
