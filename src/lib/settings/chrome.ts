export const settingsGroupLabel = "Studio";

export const settingsSections = [
  {
    id: "members",
    label: "Members",
    title: "Members",
    description: "Organization, role, people, and the concurrency cap.",
  },
  {
    id: "plan",
    label: "Plan",
    title: "Plan",
    description: "Monthly or annual. The annual plan is two months off.",
  },
  {
    id: "general",
    label: "General",
    title: "General",
    description: "Light, dark, or system.",
  },
  {
    id: "visual-styles",
    label: "Visual styles",
    title: "Visual styles",
    description: "Name a look, write a short brief, then develop it. Delete a look no project uses.",
  },
  {
    id: "banned-words",
    label: "Banned words",
    title: "Banned words",
    description: "Add and remove.",
  },
  {
    id: "prompt-packs",
    label: "Prompt packs",
    title: "Prompt packs",
    description: "House style for rewrite. Deleting a pack leaves saved scripts in place.",
  },
] as const;

export type SettingsSectionId = (typeof settingsSections)[number]["id"];

export function isSettingsSectionId(value: string): value is SettingsSectionId {
  return settingsSections.some((section) => section.id === value);
}

export function settingsSection(id: SettingsSectionId) {
  const section = settingsSections.find((item) => item.id === id);
  if (!section) {
    throw new Error(`Unknown settings section: ${id}`);
  }
  return section;
}
