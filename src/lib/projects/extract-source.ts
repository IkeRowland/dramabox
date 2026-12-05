import { readRawUpload } from "../script/upload";
import {
  maxProjectSourceCharacters,
  noTextMessage,
  projectSourceMessage,
  tooLongMessage,
} from "./source-text";

const sourceExtensions = new Set(["txt", "md", "docx", "pdf"]);

function fileExtension(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot + 1).toLowerCase();
}

export async function extractProjectSource(
  name: string,
  bytes: Uint8Array,
): Promise<{ ok: true; text: string } | { ok: false; message: string }> {
  if (!sourceExtensions.has(fileExtension(name))) {
    return { ok: false, message: noTextMessage };
  }
  try {
    const read = await readRawUpload(name, bytes);
    if ("error" in read || read.text.trim() === "") {
      return { ok: false, message: noTextMessage };
    }
    if (read.text.length > maxProjectSourceCharacters) {
      return { ok: false, message: tooLongMessage };
    }
    return { ok: true, text: read.text };
  } catch {
    return { ok: false, message: noTextMessage };
  }
}

export async function gateUploadedSource(
  file: { name: string; bytes: Uint8Array },
  createProject: (sourceText: string) => Promise<void>,
): Promise<{ ok: true; text: string } | { ok: false; message: string }> {
  const extracted = await extractProjectSource(file.name, file.bytes);
  if (!extracted.ok) return extracted;
  const problem = projectSourceMessage(extracted.text);
  if (problem) return { ok: false, message: problem };
  await createProject(extracted.text);
  return { ok: true, text: extracted.text };
}
