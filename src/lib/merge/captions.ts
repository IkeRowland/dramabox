import { z } from "zod";
import type { LineDelivery } from "../domain/shot";

export const titlePlacements = ["top", "middle", "bottom"] as const;

export type TitlePlacement = (typeof titlePlacements)[number];

export const placementSchema = z.enum(titlePlacements);

export const titleBodySchema = z
  .strictObject({
    text: z.string().trim().min(1).max(200),
    startMs: z.number().int().min(0).max(21_600_000),
    endMs: z.number().int().min(1).max(21_600_000),
    placement: placementSchema,
  })
  .refine((value) => value.endMs > value.startMs);

export const captionBodySchema = z.strictObject({
  lineId: z.uuid(),
  text: z.string().trim().min(1).max(1000),
  placement: placementSchema,
});

export type CaptionLineInput = {
  id: string;
  delivery: LineDelivery;
  text: string;
};

export type CaptionShotInput = {
  durationMs: number;
  lines: readonly CaptionLineInput[];
};

export type CaptionEdit = {
  lineId: string;
  text: string;
  placement?: TitlePlacement;
};

const voiceOverPrefix = "Voice-over: ";

function shotDuration(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.trunc(value);
}

function stamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  const pad = (value: number, width: number) => String(value).padStart(width, "0");
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(millis, 3)}`;
}

function cueSettings(placement: TitlePlacement): string {
  if (placement === "top") return " line:10%";
  if (placement === "middle") return " line:50%";
  return " line:90%";
}

function cueBody(value: string): string {
  return value.replaceAll("\r\n", "\n").replaceAll("\n", " ").replaceAll("-->", "—").trim();
}

export function captionCueText(delivery: LineDelivery, text: string): string {
  const body = cueBody(text);
  if (body === "") return "";
  if (delivery === "vo") return `${voiceOverPrefix}${body}`;
  return body;
}

export function captionTrack(shots: readonly CaptionShotInput[], edits: readonly CaptionEdit[] = []): string {
  const byLine = new Map(edits.map((edit) => [edit.lineId, edit]));
  const cues: string[] = [];
  let cursor = 0;
  for (const shot of shots) {
    const duration = shotDuration(shot.durationMs);
    const lines = shot.lines.filter((line) => line.id.trim() !== "");
    const spoken = lines.map((line) => {
      const edit = byLine.get(line.id);
      const text = captionCueText(line.delivery, edit ? edit.text : line.text);
      const placement = edit?.placement ?? "bottom";
      return { text, placement };
    });
    const count = spoken.length;
    spoken.forEach((line, index) => {
      if (line.text === "") return;
      const start = cursor + (count === 0 ? 0 : Math.round((duration * index) / count));
      const end = cursor + (count === 0 ? duration : Math.round((duration * (index + 1)) / count));
      cues.push(`${stamp(start)} --> ${stamp(Math.max(end, start))}${cueSettings(line.placement)}\n${line.text}`);
    });
    cursor += duration;
  }
  if (cues.length === 0) return "WEBVTT\n";
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}
