import { deflateRawSync } from "node:zlib";
import { expect, test } from "vitest";
import {
  readRawUpload,
  uploadEmptyMessage,
  uploadUnreadableMessage,
  uploadUnsupportedMessage,
} from "../../../src/lib/script/upload";

const encoder = new TextEncoder();

test("a text file becomes the raw draft", async () => {
  const plain = await readRawUpload("outline.txt", encoder.encode("Scene 1\nThe door opens."));
  const markdown = await readRawUpload("notes.md", encoder.encode("\uFEFF# Shot notes"));
  const utf16 = await readRawUpload("novel.text", Uint8Array.from([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]));

  expect(plain).toEqual({ text: "Scene 1\nThe door opens." });
  expect(markdown).toEqual({ text: "# Shot notes" });
  expect(utf16).toEqual({ text: "Hi" });
});

test("a docx novel keeps paragraphs and escapes", async () => {
  const xml = `<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Hello &amp; world</w:t></w:r></w:p><w:p><w:r><w:t>Shot 1</w:t></w:r></w:p></w:body></w:document>`;
  const stored = encoder.encode(xml);
  const compressed = deflateRawSync(stored);

  const fromStored = await readRawUpload("novel.docx", zipEntry("word/document.xml", stored, 0, stored));
  const fromDeflate = await readRawUpload(
    "novel.docx",
    zipEntry("word/document.xml", stored, 8, compressed),
  );

  expect(fromStored).toEqual({ text: "Hello & world\nShot 1" });
  expect(fromDeflate).toEqual({ text: "Hello & world\nShot 1" });
});

test("an epub keeps chapters in spine order", async () => {
  const container = encoder.encode(
    `<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  const opf = encoder.encode(
    `<?xml version="1.0"?><package><manifest><item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="chapter2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
  );
  const chapter1 = encoder.encode(
    `<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter 1</h1><p>The door opened.</p></body></html>`,
  );
  const chapter2 = encoder.encode(
    `<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Shot notes &amp; rain.</p></body></html>`,
  );
  const epub = zipArchive([
    { name: "META-INF/container.xml", data: container },
    { name: "OEBPS/content.opf", data: opf },
    { name: "OEBPS/chapter1.xhtml", data: chapter1 },
    { name: "OEBPS/chapter2.xhtml", data: chapter2 },
  ]);

  expect(await readRawUpload("novel.epub", epub)).toEqual({
    text: "Chapter 1\nThe door opened.\n\nShot notes & rain.",
  });
});

test("a pdf keeps the page text", async () => {
  const pdf = await readRawUpload("novel.pdf", simplePdf("Hello novel"));
  expect(pdf).toEqual({ text: "Hello novel" });
});

test("upload rejects a blank file, an unsupported file, and an unreadable archive", async () => {
  expect(await readRawUpload("empty.txt", encoder.encode("   "))).toEqual({
    error: uploadEmptyMessage,
  });
  expect(await readRawUpload("poster.png", encoder.encode("not a text file"))).toEqual({
    error: uploadUnsupportedMessage,
  });
  expect(await readRawUpload("novel.pdf", encoder.encode("%PDF"))).toEqual({
    error: uploadUnreadableMessage,
  });
  expect(await readRawUpload("broken.epub", encoder.encode("not a zip"))).toEqual({
    error: uploadUnreadableMessage,
  });
  expect(await readRawUpload("broken.docx", zipEntry("word/other.xml", encoder.encode("<w:t>x</w:t>"), 0, encoder.encode("<w:t>x</w:t>")))).toEqual({
    error: uploadUnreadableMessage,
  });
});

function simplePdf(text: string): Uint8Array {
  const escaped = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const stream = `BT /F1 24 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefAt = body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  body += `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return encoder.encode(body);
}

function zipArchive(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const localBytes: number[] = [];
  const centralBytes: number[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = Array.from(encoder.encode(file.name));
    const data = Array.from(file.data);
    const local = [
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...nameBytes,
      ...data,
    ];
    centralBytes.push(
      ...u32(0x02014b50),
      ...u16(20),
      ...u16(20),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
      ...nameBytes,
    );
    localBytes.push(...local);
    offset += local.length;
  }
  const eocd = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(files.length),
    ...u16(files.length),
    ...u32(centralBytes.length),
    ...u32(offset),
    ...u16(0),
  ];
  return Uint8Array.from([...localBytes, ...centralBytes, ...eocd]);
}

function zipEntry(name: string, stored: Uint8Array, method: 0 | 8, payload: Uint8Array): Uint8Array {
  const nameBytes = Array.from(encoder.encode(name));
  const data = Array.from(payload);
  const local = [
    ...u32(0x04034b50),
    ...u16(20),
    ...u16(0),
    ...u16(method),
    ...u16(0),
    ...u16(0),
    ...u32(0),
    ...u32(payload.length),
    ...u32(stored.length),
    ...u16(nameBytes.length),
    ...u16(0),
    ...nameBytes,
    ...data,
  ];
  const central = [
    ...u32(0x02014b50),
    ...u16(20),
    ...u16(20),
    ...u16(0),
    ...u16(method),
    ...u16(0),
    ...u16(0),
    ...u32(0),
    ...u32(payload.length),
    ...u32(stored.length),
    ...u16(nameBytes.length),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u32(0),
    ...u32(0),
    ...nameBytes,
  ];
  const eocd = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(1),
    ...u16(1),
    ...u32(central.length),
    ...u32(local.length),
    ...u16(0),
  ];
  return Uint8Array.from([...local, ...central, ...eocd]);
}

function u16(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff];
}

function u32(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff];
}
