"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import { assertGenerationAllowed } from "../../../../lib/jobs/generation-allowed";
import { spawnSubmit } from "../../../../lib/jobs/spawn-submit";
import { readReferencePage } from "../../../../lib/prompts/style-page";
import { normalizeBannedWord } from "../../../../lib/settings/banned-word";
import { mapPromptPackError, normalizePromptPack } from "../../../../lib/settings/prompt-pack";
import {
  referenceKindForFile,
  referenceLimitMessage,
  tooManyReferenceClipsMessage,
  tooManyReferenceImagesMessage,
} from "../../../../lib/styles/reference-limits";
import { removeOwnerReferenceFile, storeOwnerReferenceFile } from "../../../../lib/styles/reference-file";
import { createClient } from "../../../../lib/supabase/server";

const createOrganizationSchema = z.strictObject({
  name: z.string().trim().min(1),
});

const inviteMemberSchema = z.strictObject({
  email: z.email(),
});

const removeMemberSchema = z.strictObject({
  userId: z.uuid(),
});

const themeSchema = z.strictObject({
  theme: z.enum(["light", "dark", "system"]),
});

const addVisualStyleSchema = z.strictObject({
  name: z.string(),
  brief: z.string(),
  referenceKind: z.string().optional(),
  referenceRole: z.string().optional(),
  takeNote: z.string().optional(),
  leaveNote: z.string().optional(),
  rightsConfirmed: z.string().optional(),
  sourceUrl: z.string().optional(),
});

const editVisualStyleSchema = z.strictObject({
  styleId: z.uuid(),
  name: z.string(),
  lookLine: z.string(),
  description: z.string(),
  promptFragment: z.string(),
});

const developVisualStyleSchema = z.strictObject({
  styleId: z.uuid(),
});

const addStyleReferenceSchema = z.strictObject({
  styleId: z.uuid(),
  referenceKind: z.string().optional(),
  referenceRole: z.string(),
  takeNote: z.string().optional(),
  leaveNote: z.string().optional(),
  rightsConfirmed: z.string().optional(),
  sourceUrl: z.string().optional(),
});

const moveVisualStyleSchema = z.strictObject({
  styleId: z.uuid(),
  direction: z.enum(["up", "down"]),
});

const deleteVisualStyleSchema = z.strictObject({
  styleId: z.uuid(),
});

const addBannedWordSchema = z.strictObject({
  word: z.string(),
  replacement: z.string(),
});

const removeBannedWordSchema = z.strictObject({
  wordId: z.uuid(),
});

const addPromptPackSchema = z.strictObject({
  name: z.string(),
  body: z.string(),
});

const editPromptPackSchema = z.strictObject({
  packId: z.uuid(),
  name: z.string(),
  body: z.string(),
});

const deletePromptPackSchema = z.strictObject({
  packId: z.uuid(),
});

export type SettingsActionState = {
  message: string;
} | null;

export type CreatedVisualStyle = {
  styleId: string;
};

function unrecognized(error: z.ZodError): boolean {
  return error.issues.some((issue) => issue.code === "unrecognized_keys");
}

function textFields(formData: FormData): FormData {
  const fields = new FormData();
  for (const [key, value] of formData.entries()) {
    if (typeof value !== "string" || key.startsWith("$ACTION_")) continue;
    fields.append(key, value);
  }
  return fields;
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
  if (error instanceof ApiError && error.code === "suspended") {
    return error.message;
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

function mapPreferenceError(message: string): string {
  const code = message.trim();
  if (code === "invalid_theme") {
    return "Choose light, dark, or system.";
  }
  if (code === "blank_visual_style") {
    return "Enter a visual style name.";
  }
  if (code === "blank_prompt_fragment") {
    return "Enter a prompt fragment.";
  }
  if (code === "blank_brief") {
    return "Enter a short brief.";
  }
  if (code === "style_retired") {
    return "That visual style is retired.";
  }
  if (code === "style_in_use") {
    return "A project still uses this style.";
  }
  if (code === "style_not_ready") {
    return "That visual style is not ready.";
  }
  if (code === "style_running") {
    return "That visual style is already developing.";
  }
  if (code === "recoverable") {
    return "Recover this develop before starting another.";
  }
  if (code === "below_cost") {
    return "The develop price does not clear the provider cost.";
  }
  if (code === "balance_insufficient") {
    return "The sandbox balance cannot cover this develop.";
  }
  if (code === "concurrency_cap") {
    return "Too many jobs are already running.";
  }
  if (code === "invalid_reference") {
    return "That reference could not be saved.";
  }
  if (code.includes("too_many_reference_images")) {
    return tooManyReferenceImagesMessage();
  }
  if (code.includes("too_many_reference_clips")) {
    return tooManyReferenceClipsMessage();
  }
  if (code === "blank_prompt") {
    return "The develop result was blank.";
  }
  if (code === "blank_banned_word") {
    return "Enter a banned word.";
  }
  if (code === "duplicate_banned_word") {
    return "That word is already banned.";
  }
  if (code === "not_owner" || code === "forbidden") {
    return "You are not the owner.";
  }
  if (code === "not_authenticated") {
    return "You need to sign in.";
  }
  return "That action could not be completed.";
}

function zodMessage(
  error: z.ZodError,
  fallback: string,
  fields: Record<string, string>,
): string {
  if (unrecognized(error)) {
    return "The form included a field that is not allowed.";
  }
  for (const [field, message] of Object.entries(fields)) {
    if (error.issues.some((issue) => issue.path[0] === field)) {
      return message;
    }
  }
  return fallback;
}

async function ownerFailure(): Promise<string | null> {
  try {
    const member = await requireMember();
    if (member.role !== "owner") {
      return "You are not the owner.";
    }
    return null;
  } catch (error) {
    return memberFailure(error);
  }
}

export async function setMemberTheme(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, themeSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "Choose light, dark, or system.", {
        theme: "Choose light, dark, or system.",
      }),
    };
  }

  try {
    await requireMember();
  } catch (error) {
    return { message: memberFailure(error) };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_member_theme", {
    theme: parsed.data.theme,
  });
  if (error) {
    return { message: mapPreferenceError(error.message) };
  }

  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return null;
}

async function ownerOrganization(): Promise<
  { ok: true; organizationId: string } | { ok: false; message: string }
> {
  try {
    const member = await requireMember();
    if (member.role !== "owner") return { ok: false, message: "You are not the owner." };
    return { ok: true, organizationId: member.organizationId };
  } catch (error) {
    return { ok: false, message: memberFailure(error) };
  }
}

async function saveOwnerReference(
  organizationId: string,
  styleId: string,
  input: {
    referenceKind?: string;
    referenceRole?: string;
    takeNote?: string;
    leaveNote?: string;
    rightsConfirmed?: string;
    sourceUrl?: string;
  },
  file: FormDataEntryValue | null,
): Promise<string | null> {
  const kind = input.referenceKind?.trim() ?? "";
  if (kind === "") return null;
  if (kind !== "image" && kind !== "clip" && kind !== "url") {
    return "That reference could not be saved.";
  }
  const role = input.referenceRole?.trim() ?? "";
  if (role !== "style" && role !== "light" && role !== "camera") {
    return "That reference could not be saved.";
  }

  let storagePath: string | null = null;
  let sourceUrl: string | null = null;
  if (kind === "url") {
    sourceUrl = input.sourceUrl?.trim() ?? "";
    if (sourceUrl === "") return "Enter a reference link.";
  } else {
    if (!(file instanceof File) || file.size === 0) return "Choose an image or a clip.";
    const counts = await ownerReferenceCounts(styleId);
    if ("message" in counts) return counts.message;
    const limited = referenceLimitMessage(
      counts.images,
      counts.clips,
      kind === "image" ? 1 : 0,
      kind === "clip" ? 1 : 0,
    );
    if (limited) return limited;
    const stored = await storeOwnerReferenceFile({
      organizationId,
      styleId,
      kind,
      file,
    });
    if (!stored.ok) return stored.message;
    storagePath = stored.path;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_visual_style_reference", {
    style_id: styleId,
    kind,
    role,
    take_note: input.takeNote ?? "",
    leave_note: input.leaveNote ?? "",
    rights_confirmed: input.rightsConfirmed === "yes",
    source_url: sourceUrl,
    storage_path: storagePath,
  });
  if (error) {
    if (storagePath) await removeOwnerReferenceFile(storagePath);
    return mapPreferenceError(error.message);
  }
  return null;
}

function referenceFiles(formData: FormData): File[] {
  return formData
    .getAll("referenceFile")
    .filter((entry): entry is File => entry instanceof File && entry.size > 0);
}

async function saveOwnerReferences(
  organizationId: string,
  styleId: string,
  input: {
    referenceRole?: string;
    takeNote?: string;
    leaveNote?: string;
    rightsConfirmed?: string;
    sourceUrl?: string;
  },
  formData: FormData,
): Promise<{ ok: true; saved: number } | { ok: false; message: string }> {
  const files = referenceFiles(formData);
  const sourceUrl = input.sourceUrl?.trim() ?? "";
  if (files.length === 0 && sourceUrl === "") return { ok: true, saved: 0 };

  const counts = await ownerReferenceCounts(styleId);
  if ("message" in counts) return { ok: false, message: counts.message };

  let images = 0;
  let clips = 0;
  const planned: Array<{ kind: "image" | "clip"; file: File }> = [];
  for (const file of files) {
    const kind = referenceKindForFile(file.type);
    if (kind === null) return { ok: false, message: "Choose an image or a clip." };
    if (kind === "image") images += 1;
    else clips += 1;
    planned.push({ kind, file });
  }
  const limited = referenceLimitMessage(counts.images, counts.clips, images, clips);
  if (limited) return { ok: false, message: limited };

  const shared = {
    referenceRole: input.referenceRole,
    takeNote: input.takeNote,
    leaveNote: input.leaveNote,
    rightsConfirmed: input.rightsConfirmed,
  };
  let saved = 0;
  for (const item of planned) {
    const error = await saveOwnerReference(
      organizationId,
      styleId,
      { ...shared, referenceKind: item.kind, sourceUrl: "" },
      item.file,
    );
    if (error) {
      return { ok: false, message: saved > 0 ? `${error} Some references were saved.` : error };
    }
    saved += 1;
  }

  if (sourceUrl !== "") {
    const error = await saveOwnerReference(
      organizationId,
      styleId,
      { ...shared, referenceKind: "url", sourceUrl },
      null,
    );
    if (error) {
      return { ok: false, message: saved > 0 ? `${error} Some references were saved.` : error };
    }
    saved += 1;
  }

  return { ok: true, saved };
}

async function ownerReferenceCounts(
  styleId: string,
): Promise<{ images: number; clips: number } | { message: string }> {
  const supabase = await createClient();
  const listed = await supabase
    .from("visual_style_references")
    .select("kind")
    .eq("style_id", styleId)
    .eq("origin", "owner");
  if (listed.error) return { message: "That reference could not be saved." };
  const rows = (listed.data ?? []) as Array<{ kind?: string }>;
  return {
    images: rows.filter((row) => row.kind === "image").length,
    clips: rows.filter((row) => row.kind === "clip").length,
  };
}

export async function addVisualStyle(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState | CreatedVisualStyle> {
  const parsed = readForm(textFields(formData), addVisualStyleSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "Enter a visual style name.", {
        name: "Enter a visual style name.",
        brief: "Enter a short brief.",
      }),
    };
  }
  if (parsed.data.name.trim() === "") return { message: "Enter a visual style name." };
  if (parsed.data.brief.trim() === "") return { message: "Enter a short brief." };

  const owner = await ownerOrganization();
  if (!owner.ok) return { message: owner.message };

  const incoming = referenceFiles(formData);
  let images = 0;
  let clips = 0;
  for (const file of incoming) {
    const kind = referenceKindForFile(file.type);
    if (kind === null) return { message: "Choose an image or a clip." };
    if (kind === "image") images += 1;
    else clips += 1;
  }
  const limited = referenceLimitMessage(0, 0, images, clips);
  if (limited) return { message: limited };

  const supabase = await createClient();
  const created = await supabase.rpc("add_visual_style", {
    name: parsed.data.name,
    brief: parsed.data.brief,
    prompt_fragment: "",
  });
  if (created.error) return { message: mapPreferenceError(created.error.message) };
  if (typeof created.data !== "string") {
    return { message: "That action could not be completed." };
  }

  const saved = await saveOwnerReferences(owner.organizationId, created.data, parsed.data, formData);
  revalidatePath("/settings");
  if (!saved.ok) return { message: saved.message };
  return { styleId: created.data };
}

export async function updateVisualStyle(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, editVisualStyleSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "That action could not be completed.", {
        name: "Enter a visual style name.",
      }),
    };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_visual_style", {
    style_id: parsed.data.styleId,
    name: parsed.data.name,
    prompt_fragment: parsed.data.promptFragment,
    look_line: parsed.data.lookLine,
    description: parsed.data.description,
  });
  if (error) {
    return { message: mapPreferenceError(error.message) };
  }

  revalidatePath("/settings");
  return null;
}

export async function addStyleReference(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(textFields(formData), addStyleReferenceSchema);
  if (!parsed.ok) {
    return { message: "That reference could not be saved." };
  }

  const owner = await ownerOrganization();
  if (!owner.ok) return { message: owner.message };

  const saved = await saveOwnerReferences(owner.organizationId, parsed.data.styleId, parsed.data, formData);
  revalidatePath("/settings");
  if (!saved.ok) return { message: saved.message };
  if (saved.saved === 0) return { message: "Choose an image, a clip, or enter a link." };
  return null;
}

export async function developVisualStyle(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, developVisualStyleSchema);
  if (!parsed.ok) {
    return { message: "That action could not be completed." };
  }

  const owner = await ownerOrganization();
  if (!owner.ok) return { message: owner.message };

  const allowed = await assertGenerationAllowed(owner.organizationId);
  if (!allowed.ok) return { message: allowed.message };

  const supabase = await createClient();
  const listed = await supabase
    .from("visual_style_references")
    .select("id, kind, rights_confirmed, source_url, origin")
    .eq("style_id", parsed.data.styleId)
    .eq("origin", "owner");
  if (listed.error) return { message: "That action could not be completed." };

  const references = (listed.data ?? []) as Array<{
    id: string;
    kind: string;
    rights_confirmed: boolean;
    source_url: string | null;
  }>;
  for (const reference of references) {
    if (!reference.rights_confirmed || reference.kind !== "url") continue;
    if (typeof reference.source_url !== "string" || reference.source_url.trim() === "") continue;
    const extract = await readReferencePage(reference.source_url);
    const saved = await supabase.rpc("set_visual_style_reference_extract", {
      reference_id: reference.id,
      page_extract: extract,
    });
    if (saved.error) return { message: mapPreferenceError(saved.error.message) };
  }

  const started = await supabase.rpc("enqueue_style_develop", {
    style_id: parsed.data.styleId,
  });
  if (started.error) return { message: mapPreferenceError(started.error.message) };
  if (typeof started.data === "string") await spawnSubmit(started.data, owner.organizationId);

  revalidatePath("/settings");
  revalidatePath("/projects");
  return null;
}

export async function moveVisualStyle(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, moveVisualStyleSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "That action could not be completed.", {}),
    };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("move_visual_style", {
    style_id: parsed.data.styleId,
    direction: parsed.data.direction,
  });
  if (error) {
    return { message: mapPreferenceError(error.message) };
  }

  revalidatePath("/settings");
  return null;
}

export async function deleteVisualStyle(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, deleteVisualStyleSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "That action could not be completed.", {}),
    };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_visual_style", {
    style_id: parsed.data.styleId,
  });
  if (error) {
    return { message: mapPreferenceError(error.message) };
  }

  revalidatePath("/settings");
  revalidatePath("/projects");
  return null;
}

export async function addBannedWord(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, addBannedWordSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "Enter a banned word.", {
        word: "Enter a banned word.",
      }),
    };
  }

  const normalized = normalizeBannedWord(
    parsed.data.word,
    parsed.data.replacement,
  );
  if (!normalized) {
    return { message: "Enter a banned word." };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_banned_word", {
    word: normalized.word,
    replacement: normalized.replacement,
  });
  if (error) {
    return { message: mapPreferenceError(error.message) };
  }

  revalidatePath("/settings");
  return null;
}

export async function removeBannedWord(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, removeBannedWordSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "That action could not be completed.", {}),
    };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_banned_word", {
    word_id: parsed.data.wordId,
  });
  if (error) {
    return { message: mapPreferenceError(error.message) };
  }

  revalidatePath("/settings");
  return null;
}

export async function addPromptPack(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, addPromptPackSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "That action could not be completed.", {
        name: "Enter a pack name.",
        body: "Enter the pack text.",
      }),
    };
  }

  const normalized = normalizePromptPack(parsed.data.name, parsed.data.body);
  if (!normalized.ok) {
    return {
      message: mapPromptPackError(normalized.code) ?? "That action could not be completed.",
    };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_prompt_pack", {
    name: normalized.name,
    body: normalized.body,
  });
  if (error) {
    return { message: mapPromptPackError(error.message) ?? "That action could not be completed." };
  }

  revalidatePath("/settings");
  revalidatePath("/projects", "layout");
  return null;
}

export async function updatePromptPack(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, editPromptPackSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "That action could not be completed.", {
        name: "Enter a pack name.",
        body: "Enter the pack text.",
      }),
    };
  }

  const normalized = normalizePromptPack(parsed.data.name, parsed.data.body);
  if (!normalized.ok) {
    return {
      message: mapPromptPackError(normalized.code) ?? "That action could not be completed.",
    };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_prompt_pack", {
    pack_id: parsed.data.packId,
    name: normalized.name,
    body: normalized.body,
  });
  if (error) {
    return { message: mapPromptPackError(error.message) ?? "That action could not be completed." };
  }

  revalidatePath("/settings");
  revalidatePath("/projects", "layout");
  return null;
}

export async function deletePromptPack(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const parsed = readForm(formData, deletePromptPackSchema);
  if (!parsed.ok) {
    return {
      message: zodMessage(parsed.error, "That action could not be completed.", {}),
    };
  }

  const denied = await ownerFailure();
  if (denied) return { message: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_prompt_pack", {
    pack_id: parsed.data.packId,
  });
  if (error) {
    return { message: mapPromptPackError(error.message) ?? "That action could not be completed." };
  }

  revalidatePath("/settings");
  revalidatePath("/projects", "layout");
  return null;
}
