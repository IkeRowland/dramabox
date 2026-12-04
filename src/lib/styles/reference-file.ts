import { createAdminClient } from "../supabase/admin";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const clipTypes = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export async function storeOwnerReferenceFile(input: {
  organizationId: string;
  styleId: string;
  kind: "image" | "clip";
  file: File;
}): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  const allowed = input.kind === "image" ? imageTypes : clipTypes;
  if (!allowed.has(input.file.type)) {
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
