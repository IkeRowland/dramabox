import type { LineDelivery } from "../domain/shot";

export const dialogueMixGain = "0.125" as const;
export const openMixGain = "0.25" as const;
export const roomMixGain = "0.063" as const;

const offCamera = new Set<LineDelivery>(["vo", "os", "phone"]);

export type MixLine = {
  delivery: LineDelivery;
  stemPath: string | null;
};

export type MixShotInput = {
  number: number;
  picturePath: string;
  durationMs: number;
  soundCue: string | null;
  lines: readonly MixLine[];
};

export type MixBedsInput = {
  musicPath: string | null;
  effectsPath: string | null;
  roomPath: string | null;
};

export type PictureAudio = {
  kind: "picture";
  shotNumber: number;
  path: string;
  startMs: number;
  durationMs: number;
};

export type SpeechAudio = {
  kind: "speech";
  shotNumber: number;
  path: string;
  startMs: number;
  delivery: "vo" | "os" | "phone";
};

export type EffectCue = {
  shotNumber: number;
  startMs: number;
};

export type DialogueWindow = {
  startMs: number;
  endMs: number;
};

export type GainSpan = {
  startMs: number;
  endMs: number;
  gain: typeof dialogueMixGain | typeof openMixGain;
};

export type MixPlan = {
  picture: PictureAudio[];
  speech: SpeechAudio[];
  cues: EffectCue[];
  dialogue: DialogueWindow[];
  music: { path: string; spans: GainSpan[] } | null;
  effects: { path: string; spans: GainSpan[]; cues: EffectCue[] } | null;
  room: { path: string; gain: typeof roomMixGain } | null;
};

function filled(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function shotDuration(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}

function mergeWindows(windows: readonly DialogueWindow[]): DialogueWindow[] {
  const sorted = windows
    .filter((window) => window.endMs > window.startMs)
    .map((window) => ({ startMs: window.startMs, endMs: window.endMs }))
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  const merged: DialogueWindow[] = [];
  for (const window of sorted) {
    const last = merged.at(-1);
    if (!last || window.startMs > last.endMs) {
      merged.push(window);
      continue;
    }
    last.endMs = Math.max(last.endMs, window.endMs);
  }
  return merged;
}

function gainSpans(totalMs: number, windows: readonly DialogueWindow[]): GainSpan[] {
  const dialogue = mergeWindows(windows);
  if (totalMs <= 0) {
    return [{ startMs: 0, endMs: 0, gain: dialogue.length > 0 ? dialogueMixGain : openMixGain }];
  }
  const spans: GainSpan[] = [];
  let cursor = 0;
  for (const window of dialogue) {
    const start = Math.max(0, Math.min(totalMs, window.startMs));
    const end = Math.max(start, Math.min(totalMs, window.endMs));
    if (start > cursor) spans.push({ startMs: cursor, endMs: start, gain: openMixGain });
    if (end > start) spans.push({ startMs: start, endMs: end, gain: dialogueMixGain });
    cursor = Math.max(cursor, end);
  }
  if (cursor < totalMs) spans.push({ startMs: cursor, endMs: totalMs, gain: openMixGain });
  if (spans.length === 0) spans.push({ startMs: 0, endMs: totalMs, gain: openMixGain });
  return spans;
}

export function mixPlan(shots: readonly MixShotInput[], beds: MixBedsInput): MixPlan {
  let cursor = 0;
  const picture: PictureAudio[] = [];
  const speech: SpeechAudio[] = [];
  const cues: EffectCue[] = [];
  const dialogue: DialogueWindow[] = [];
  const effectsPath = filled(beds.effectsPath) ? beds.effectsPath.trim() : null;

  for (const shot of shots) {
    const startMs = cursor;
    const durationMs = shotDuration(shot.durationMs);
    picture.push({
      kind: "picture",
      shotNumber: shot.number,
      path: shot.picturePath,
      startMs,
      durationMs,
    });

    let heard = false;
    for (const line of shot.lines) {
      if (line.delivery === "on_camera") {
        heard = true;
        continue;
      }
      if (!offCamera.has(line.delivery) || !filled(line.stemPath)) continue;
      heard = true;
      speech.push({
        kind: "speech",
        shotNumber: shot.number,
        path: line.stemPath.trim(),
        startMs,
        delivery: line.delivery,
      });
    }

    if (heard && durationMs > 0) dialogue.push({ startMs, endMs: startMs + durationMs });
    if (filled(shot.soundCue) && effectsPath) cues.push({ shotNumber: shot.number, startMs });
    cursor += durationMs;
  }

  const spans = gainSpans(cursor, dialogue);
  const musicPath = filled(beds.musicPath) ? beds.musicPath.trim() : null;
  const roomPath = filled(beds.roomPath) ? beds.roomPath.trim() : null;

  return {
    picture,
    speech,
    cues,
    dialogue: mergeWindows(dialogue),
    music: musicPath ? { path: musicPath, spans } : null,
    effects: effectsPath ? { path: effectsPath, spans, cues } : null,
    room: roomPath ? { path: roomPath, gain: roomMixGain } : null,
  };
}
