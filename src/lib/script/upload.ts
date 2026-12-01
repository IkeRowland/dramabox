export const uploadLabel = "Upload";

export const uploadHelp = "Upload a novel, an outline, or shot notes";

export const rawUploadAccept =
  ".txt,.md,.markdown,.text,.docx,.pdf,.epub,text/plain,text/markdown,application/pdf,application/epub+zip";

export const uploadUnsupportedMessage = "Upload a .txt, .md, .docx, .pdf, or .epub file.";

export const uploadEmptyMessage = "That file has no text.";

export const uploadUnreadableMessage = "That file could not be read.";

const textExtensions = new Set(["txt", "md", "markdown", "text"]);
const archiveExtensions = new Set(["docx", "pdf", "epub"]);
const pdfPageLimit = 3000;

export async function readRawUpload(
  name: string,
  bytes: Uint8Array,
): Promise<{ text: string } | { error: string }> {
  const extension = fileExtension(name);
  try {
    const text = await textForExtension(extension, bytes);
    if (text === null) {
      return {
        error: archiveExtensions.has(extension) ? uploadUnreadableMessage : uploadUnsupportedMessage,
      };
    }
    if (text.trim() === "") return { error: uploadEmptyMessage };
    return { text };
  } catch {
    return { error: uploadUnreadableMessage };
  }
}

async function textForExtension(extension: string, bytes: Uint8Array): Promise<string | null> {
  if (extension === "docx") return textFromDocxXml(await docxDocumentXml(bytes));
  if (extension === "pdf") return textFromPdf(bytes);
  if (extension === "epub") return textFromEpub(bytes);
  if (textExtensions.has(extension)) return decodePlainText(bytes);
  return null;
}

export function textFromDocxXml(xml: string | null): string | null {
  if (xml === null) return null;
  const paragraphs = xml.split(/<w:p(?:\s[^>]*)?>/).slice(1);
  return paragraphs
    .map((paragraph) => {
      const body = paragraph.split("</w:p>")[0] ?? "";
      const withBreaks = body.replace(/<w:tab\/>/g, "\t").replace(/<w:br\/>/g, "\n");
      const parts: string[] = [];
      for (const match of withBreaks.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)) {
        parts.push(decodeXml(match[1] ?? ""));
      }
      return parts.join("");
    })
    .join("\n");
}

function fileExtension(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot + 1).toLowerCase();
}

function decodePlainText(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  return new TextDecoder("utf-8").decode(bytes);
}

const namedEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (entity, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#")) {
      const code = body.startsWith("#x") ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1));
      if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return entity;
      return String.fromCodePoint(code);
    }
    return namedEntities[body] ?? entity;
  });
}

async function textFromPdf(bytes: Uint8Array): Promise<string | null> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes.slice(), {
    isImageDecoderSupported: false,
    isOffscreenCanvasSupported: false,
    maxImageSize: 16_777_216,
  });
  if (pdf.numPages > pdfPageLimit) return null;
  const extracted = await extractText(pdf, { mergePages: true });
  return extracted.text;
}

async function textFromEpub(bytes: Uint8Array): Promise<string | null> {
  const entries = listZip(bytes);
  if (!entries) return null;
  const container = await zipFileText(bytes, entries, "META-INF/container.xml");
  const opfPath = container ? attr(container, "full-path") : null;
  if (!opfPath) return null;
  const opf = await zipFileText(bytes, entries, opfPath);
  if (!opf) return null;

  const manifest = new Map<string, string>();
  for (const match of opf.matchAll(/<item\b([^>]*)\/?>/gi)) {
    const id = attr(match[1] ?? "", "id");
    const href = attr(match[1] ?? "", "href");
    if (id && href) manifest.set(id, href);
  }

  const base = directoryOf(opfPath);
  const chapters: string[] = [];
  let found = 0;
  for (const match of opf.matchAll(/<itemref\b([^>]*)\/?>/gi)) {
    const href = manifest.get(attr(match[1] ?? "", "idref") ?? "");
    if (!href) continue;
    const html = await zipFileText(bytes, entries, resolveZipPath(base, href));
    if (html === null) continue;
    found += 1;
    const text = textFromHtml(html);
    if (text !== "") chapters.push(text);
  }
  if (found === 0) return null;
  return chapters.join("\n\n");
}

function textFromHtml(html: string): string {
  const withoutNoise = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  const withBreaks = withoutNoise
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|article)>/gi, "\n");
  return decodeXml(withBreaks.replace(/<[^>]+>/g, ""))
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function attr(source: string, name: string): string | null {
  const match = source.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
  const value = match?.[2] ?? match?.[3];
  return value === undefined ? null : value;
}

function directoryOf(path: string): string {
  const normalized = path.replaceAll("\\", "/");
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}

function resolveZipPath(baseDir: string, href: string): string {
  let clean = href.split("#")[0]?.split("?")[0] ?? "";
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Keep the raw href when it is not valid percent-encoding.
  }
  const parts = baseDir.split("/").filter(Boolean);
  for (const part of clean.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
};

async function docxDocumentXml(bytes: Uint8Array): Promise<string | null> {
  const entries = listZip(bytes);
  if (!entries) return null;
  return zipFileText(bytes, entries, "word/document.xml");
}

function listZip(bytes: Uint8Array): ZipEntry[] | null {
  const directory = centralDirectory(bytes);
  if (!directory) return null;
  const entries: ZipEntry[] = [];
  let cursor = directory.offset;
  for (let index = 0; index < directory.count; index += 1) {
    if (readU32(bytes, cursor) !== 0x02014b50) return null;
    const method = readU16(bytes, cursor + 10);
    const compressedSize = readU32(bytes, cursor + 20);
    const nameLength = readU16(bytes, cursor + 28);
    const extraLength = readU16(bytes, cursor + 30);
    const commentLength = readU16(bytes, cursor + 32);
    const localOffset = readU32(bytes, cursor + 42);
    const name = new TextDecoder("utf-8").decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    entries.push({
      name: name.replaceAll("\\", "/").replace(/^\/+/, ""),
      method,
      compressedSize,
      localOffset,
    });
  }
  return entries;
}

async function zipFileText(bytes: Uint8Array, entries: ZipEntry[], path: string): Promise<string | null> {
  const wanted = path.replaceAll("\\", "/").replace(/^\/+/, "").split("#")[0]?.split("?")[0] ?? "";
  const entry =
    entries.find((item) => item.name === wanted) ??
    entries.find((item) => item.name.toLowerCase() === wanted.toLowerCase());
  if (!entry) return null;
  return inflateEntry(bytes, entry.localOffset, entry.method, entry.compressedSize);
}

function centralDirectory(bytes: Uint8Array): { offset: number; count: number } | null {
  const start = Math.max(0, bytes.length - 22 - 0xffff);
  for (let index = bytes.length - 22; index >= start; index -= 1) {
    if (readU32(bytes, index) !== 0x06054b50) continue;
    const count = readU16(bytes, index + 10);
    const offset = readU32(bytes, index + 16);
    if (offset === 0xffffffff || count === 0xffff) return null;
    return { offset, count };
  }
  return null;
}

async function inflateEntry(
  bytes: Uint8Array,
  localOffset: number,
  method: number,
  compressedSize: number,
): Promise<string | null> {
  if (readU32(bytes, localOffset) !== 0x04034b50) return null;
  const nameLength = readU16(bytes, localOffset + 26);
  const extraLength = readU16(bytes, localOffset + 28);
  const start = localOffset + 30 + nameLength + extraLength;
  const data = bytes.subarray(start, start + compressedSize);
  if (method === 0) return new TextDecoder("utf-8").decode(data);
  if (method !== 8 || typeof DecompressionStream === "undefined") return null;
  const payload = new ArrayBuffer(data.byteLength);
  new Uint8Array(payload).set(data);
  const stream = new Blob([payload]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const inflated = new Uint8Array(await new Response(stream).arrayBuffer());
  return new TextDecoder("utf-8").decode(inflated);
}

function readU16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16) |
    ((bytes[offset + 3] ?? 0) << 24)
  ) >>> 0;
}
