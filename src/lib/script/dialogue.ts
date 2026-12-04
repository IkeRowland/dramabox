import type { LineDelivery } from "../domain/shot";

export type { LineDelivery };

export const lineDeliveries = ["on_camera", "vo", "os", "phone"] as const satisfies readonly LineDelivery[];

export type DialogueLine = {
  name: string;
  delivery: LineDelivery;
  performance: string;
  text: string;
};

const deliveryMarks: Record<string, LineDelivery> = {
  "V.O.": "vo",
  "O.S.": "os",
  phone: "phone",
};

const markLabels: Record<Exclude<LineDelivery, "on_camera">, string> = {
  vo: "V.O.",
  os: "O.S.",
  phone: "phone",
};

function readCue(paren: string): { delivery: LineDelivery; performance: string } {
  const trimmed = paren.trim();
  if (trimmed === "") return { delivery: "on_camera", performance: "" };
  const parts = trimmed
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  if (parts.length === 0) return { delivery: "on_camera", performance: "" };
  const delivery = deliveryMarks[parts[0] ?? ""];
  if (!delivery) return { delivery: "on_camera", performance: trimmed };
  return { delivery, performance: parts.slice(1).join(", ") };
}

export function parseDialogueLine(raw: string): DialogueLine | null {
  const line = raw.trim();
  if (line === "" || line.startsWith("#")) return null;
  const colon = line.indexOf(":");
  if (colon <= 0) return null;
  const head = line.slice(0, colon).trim();
  const tail = line.slice(colon + 1).trim();
  if (head === "" || head.includes("|")) return null;

  const headParen = /^(.*\S)\s*\(([^)]*)\)\s*$/.exec(head);
  let name = head;
  let paren = "";
  let text = tail;
  if (headParen) {
    name = (headParen[1] ?? "").trim();
    paren = (headParen[2] ?? "").trim();
  }
  if (name === "" || name.includes("(") || name.includes(")")) return null;
  if (paren === "") {
    const tailParen = /^\(([^)]*)\)\s*(.*)$/.exec(tail);
    if (tailParen) {
      paren = (tailParen[1] ?? "").trim();
      text = (tailParen[2] ?? "").trim();
    }
  }
  const cue = readCue(paren);
  return { name, delivery: cue.delivery, performance: cue.performance, text };
}

export function dialogueLines(script: string): DialogueLine[] {
  return script
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .flatMap((line) => {
      const parsed = parseDialogueLine(line);
      return parsed ? [parsed] : [];
    });
}

export function formatDialogueLine(line: DialogueLine): string {
  const mark = line.delivery === "on_camera" ? "" : markLabels[line.delivery];
  const parts = [mark, line.performance].filter((part) => part !== "");
  const cue = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  const spoken = line.text === "" ? "" : ` ${line.text}`;
  return `${line.name}${cue}:${spoken}`;
}

export function deliveryForSpokenLine(script: string, name: string, text: string): LineDelivery {
  const speaker = name.trim();
  const spoken = text.trim();
  if (speaker === "" || spoken === "") return "on_camera";
  for (const line of dialogueLines(script)) {
    if (line.text !== spoken) continue;
    if (line.name !== speaker) continue;
    return line.delivery;
  }
  return "on_camera";
}
