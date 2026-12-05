import { referenceKindForFile } from "./reference-limits";
import { createAdminClient } from "../supabase/admin";

export async function storeOwnerReferenceFile(input: {
  organizationId: string;
  styleId: string;
  kind: "image" | "clip";
  file: File;
}): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  if (referenceKindForFile(input.file.type) !== input.kind) {
    return { ok: false, message: "Choose an image or a clip." };
  }
  if (input.file.size <= 0 || input.file.size > 20_000_000) {
    return { ok: false, message: "That reference could not be saved." };
  }

  const path = `${input.organizationId}/${input.styleId}/owner/${crypto.randomUUID()}`;
  try {
    const admin = createAdminClient();
    const uploaded = await admin.storage.from("style-references").upload(path, input.file, {
      contentType: input.file.type,
      upsert: false,
    });
    if (uploaded.error) return { ok: false, message: "That reference could not be saved." };
    return { ok: true, path };
  } catch {
    return { ok: false, message: "That reference could not be saved." };
  }
}

export async function removeOwnerReferenceFile(path: string): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.storage.from("style-references").remove([path]);
  } catch {
    return;
  }
}
