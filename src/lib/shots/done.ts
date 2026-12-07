import type { LineDelivery } from "../domain/shot";

export type DoneLine = {
  id: string;
  delivery: LineDelivery;
  speechOutput: string | null;
  text?: string;
};

export type DoneShot = {
  id: string;
  number?: number;
  videoOutput: string | null;
  lines: readonly DoneLine[];
};

export type EpisodeDoneGaps = {
  shotsMissingClip: string[];
  linesMissingSpeech: string[];
};

function filled(value: string | null): boolean {
  return value !== null && value.trim() !== "";
}

const offCamera = new Set<LineDelivery>(["vo", "os", "phone"]);

export function episodeDoneGaps(shots: readonly DoneShot[]): EpisodeDoneGaps {
  const shotsMissingClip: string[] = [];
  const linesMissingSpeech: string[] = [];
  for (const shot of shots) {
    const onCamera = shot.lines.some((line) => line.delivery === "on_camera");
    if (onCamera && !filled(shot.videoOutput)) shotsMissingClip.push(shot.id);
    for (const line of shot.lines) {
      if (!offCamera.has(line.delivery)) continue;
      if (!filled(line.speechOutput)) linesMissingSpeech.push(line.id);
    }
  }
  return { shotsMissingClip, linesMissingSpeech };
}

export function episodeReadyToFinish(shots: readonly DoneShot[]): boolean {
  const gaps = episodeDoneGaps(shots);
  return gaps.shotsMissingClip.length === 0 && gaps.linesMissingSpeech.length === 0;
}

function shotCode(number: number | undefined): string {
  const safe = typeof number === "number" && Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
  return String(safe).padStart(2, "0");
}

export function mergeSpeechBlock(shots: readonly DoneShot[]): string | null {
  const gaps = episodeDoneGaps(shots);
  if (gaps.shotsMissingClip.length === 0 && gaps.linesMissingSpeech.length === 0) return null;
  if (gaps.shotsMissingClip.length > 0) {
    const shot = shots.find((item) => item.id === gaps.shotsMissingClip[0]);
    return `Shot ${shotCode(shot?.number)} has no clip.`;
  }
  const lineId = gaps.linesMissingSpeech[0];
  for (const shot of shots) {
    const line = shot.lines.find((item) => item.id === lineId);
    if (!line) continue;
    return `This line has no speech clip: ${line.text ?? ""}`;
  }
  return null;
}
