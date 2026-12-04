import type { LineDelivery } from "../domain/shot";

export type DoneLine = {
  id: string;
  delivery: LineDelivery;
  speechOutput: string | null;
};

export type DoneShot = {
  id: string;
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
