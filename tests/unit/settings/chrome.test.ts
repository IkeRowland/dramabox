import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  isSettingsSectionId,
  settingsGroupLabel,
  settingsSection,
  settingsSections,
} from "../../../src/lib/settings/chrome";

const page = readFileSync("src/app/(studio)/(chrome)/settings/page.tsx", "utf8");
const chrome = readFileSync("src/components/settings/SettingsChrome.tsx", "utf8");
const actions = readFileSync("src/app/(studio)/(chrome)/settings/actions.ts", "utf8");

test("the settings nav is Studio and the six sections", () => {
  expect(settingsGroupLabel).toBe("Studio");
  expect(settingsSections.map((section) => section.label)).toEqual([
    "Members",
    "Plan",
    "General",
    "Visual styles",
    "Banned words",
    "Prompt packs",
  ]);
  expect(settingsSections.map((section) => section.id)).toEqual([
    "members",
    "plan",
    "general",
    "visual-styles",
    "banned-words",
    "prompt-packs",
  ]);
  expect(isSettingsSectionId("members")).toBe(true);
  expect(isSettingsSectionId("updates")).toBe(false);
  expect(settingsSection("general").description).toBe("Light, dark, or system.");
});

test("the settings frame is a 220px nav and an 880px stack of raised cards", () => {
  expect(chrome).toContain("w-[220px]");
  expect(chrome).toContain("p-4");
  expect(chrome).toContain("max-w-[880px]");
  expect(chrome).toContain("gap-4");
  expect(chrome).toContain("p-6");
  expect(chrome).toContain("rounded-card");
  expect(chrome).toContain("bg-raised");
  expect(chrome).toContain("rounded-control");
  expect(chrome).toContain("text-accent");
  expect(chrome).toContain("settingsGroupLabel");
  expect(chrome).toContain("scrollTo");
  expect(chrome).toContain('aria-label="Settings"');
  expect(page).toContain("<SettingsChrome>");
  expect(page).toContain('id={membersSection.id}');
  expect(page).toContain('id={generalSection.id}');
  expect(page).toContain('id={stylesSection.id}');
  expect(page).toContain('id={wordsSection.id}');
  expect(page).toContain('settingsSection("members")');
  expect(page).toContain('settingsSection("plan")');
  expect(page).toContain('settingsSection("general")');
  expect(page).toContain('settingsSection("visual-styles")');
  expect(page).toContain('settingsSection("banned-words")');
  expect(page).toContain('settingsSection("prompt-packs")');
  expect(page).toContain("No prompt packs yet.");
  expect(page).toContain("Add pack");
  expect(page).toContain("Delete");
  expect(page).not.toContain("AI services");
  expect(page).not.toContain("base URL");
  expect(page).not.toContain("storage path");
  expect(page).not.toContain("updater");
  expect(page).not.toContain("provider key");
  expect(chrome).not.toContain("huobao");
  expect(page).not.toContain("huobao");
});

test("the shipped forms stay on the cards and still save through the existing functions", () => {
  expect(page).toContain("<ThemeForm theme={theme} />");
  expect(page).toContain("Concurrency cap {organization.concurrency_cap}");
  expect(page).toContain("{isOwner ? (");
  expect(page).toContain("<InviteMemberForm />");
  expect(page).toContain('isOwner && member.role === "member"');
  expect(page).toContain("<RemoveMemberForm userId={member.userId} />");
  const styleCard = readFileSync(
    "src/app/(studio)/(chrome)/settings/visual-style-card.tsx",
    "utf8",
  );
  expect(page).toContain("<VisualStyleCard");
  expect(page).not.toContain("Retired");
  expect(styleCard).toContain("<EditVisualStyleForm");
  expect(styleCard).toContain("<MoveVisualStyleForm");
  expect(styleCard).toContain("<DeleteVisualStyleForm");
  expect(styleCard).toContain("<DevelopVisualStyleForm");
  expect(page).toContain("{isOwner ? <AddVisualStyleForm /> : null}");
  expect(page).toContain("{isOwner ? <RemoveBannedWordForm wordId={entry.id} /> : null}");
  expect(page).toContain("{isOwner ? <AddBannedWordForm /> : null}");
  expect(page).toContain("memberships.length === 0");
  expect(page).toContain("showNav={false}");
  expect(page).toContain("<CreateOrganizationForm />");
  expect(page).not.toContain('.from("episodes")');
  expect(actions).toContain('supabase.rpc("set_member_theme"');
  expect(actions).toContain('supabase.rpc("add_visual_style"');
  expect(actions).toContain('supabase.rpc("update_visual_style"');
  expect(actions).toContain('supabase.rpc("move_visual_style"');
  expect(actions).toContain('supabase.rpc("delete_visual_style"');
  expect(actions).not.toContain('supabase.rpc("retire_visual_style"');
  expect(actions).toContain('supabase.rpc("add_banned_word"');
  expect(actions).toContain('supabase.rpc("remove_banned_word"');
  expect(actions).not.toContain("raw_text");
  expect(actions).not.toContain("episodes");
});

test("prompt packs use their own icon and the project choice stays out of the rewrite route", () => {
  const packIcon = chrome.indexOf('id === "prompt-packs"');
  const fallback = chrome.indexOf("return <BannedIcon />");
  expect(packIcon).toBeGreaterThan(-1);
  expect(fallback).toBeGreaterThan(packIcon);

  const summary = readFileSync("src/components/projects/ProjectSummaryBar.tsx", "utf8");
  const choice = readFileSync(
    "src/app/(studio)/(chrome)/projects/[projectId]/set-prompt-pack-form.tsx",
    "utf8",
  );
  const rewrite = readFileSync("src/app/api/episodes/[episodeId]/rewrite/route.ts", "utf8");
  expect(summary).toContain("PromptPackChoice");
  expect(choice).toContain("Prompt pack");
  expect(choice).toContain("None");
  expect(rewrite).not.toContain("prompt_packs");
  expect(rewrite).not.toContain("system_prompt");
});
