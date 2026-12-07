import { spawn } from "node:child_process";
import type { TitlePlacement } from "./captions";
import { dialogueMixGain, openMixGain, roomMixGain } from "./mix";

export const ffmpegMissingMessage = "ffmpeg is not available.";
export const filmStitchFailedMessage = "The film could not be stitched.";
export const loudnormTarget = "loudnorm=I=-16:TP=-1.5:LRA=11";

const mixGains = new Set<string>([dialogueMixGain, openMixGain, roomMixGain]);

export type FilmTitle = {
  text: string;
  startMs: number;
  endMs: number;
  placement: TitlePlacement;
};

export type FilmMix = {
  speech: readonly { file: string; startMs: number }[];
  musicFile: string | null;
  effectsFile: string | null;
  effectStarts: readonly number[];
  roomFile: string | null;
  dialogue: readonly { startMs: number; endMs: number }[];
};

export function volumeArguments(): string[] {
  return ["volume", dialogueMixGain, "volume", openMixGain, "volume", roomMixGain];
}

// Gain pairs stay separate in the argument list. Spawn drops them so ffmpeg does not
// read "volume" as an output name; the filter graph already carries volume=<gain>.
export function commandArguments(args: readonly string[]): string[] {
  const command: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] ?? "";
    const next = args[index + 1];
    if (token === "volume" && typeof next === "string" && mixGains.has(next)) {
      index += 1;
      continue;
    }
    // The filter graph already draws the title. Drop the pair so ffmpeg does not
    // treat the title text as an output name. The text stays one argv element until then.
    if (token === "drawtext") {
      index += 1;
      continue;
    }
    command.push(token);
  }
  return command;
}

export function gradeScale(width: number, height: number): string {
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

export function mergeFrameSize(resolution: string, aspect: string): { width: number; height: number } {
  const shortSide = resolution.trim().toLowerCase() === "480p" ? 480 : 720;
  const longSide = shortSide === 480 ? 854 : 1280;
  if (aspect.trim() === "9:16") return { width: shortSide, height: longSide };
  return { width: longSide, height: shortSide };
}

function seconds(ms: number): string {
  const value = Number.isFinite(ms) ? ms / 1000 : 0;
  return value.toFixed(3);
}

function escapeDrawtext(value: string): string {
  return value
    .replaceAll("\\", "/")
    .replaceAll("'", "’")
    .replaceAll("%", "\\%")
    .replaceAll("\r\n", " ")
    .replaceAll("\n", " ")
    .replaceAll("\r", " ");
}

function titleDrawtext(title: FilmTitle): string | null {
  const text = title.text.trim();
  if (text === "") return null;
  const start = Math.max(0, Math.trunc(title.startMs));
  const end = Math.max(0, Math.trunc(title.endMs));
  if (end <= start) return null;
  const y =
    title.placement === "top" ? "h*0.08" : title.placement === "middle" ? "(h-text_h)/2" : "h-text_h-h*0.08";
  const enable = `between(t\\,${seconds(start)}\\,${seconds(end)})`;
  return `drawtext=text='${escapeDrawtext(text)}':expansion=none:fontcolor=white:fontsize=48:borderw=2:bordercolor=black:x=(w-text_w)/2:y=${y}:enable='${enable}'`;
}

function duckedVolume(windows: readonly { startMs: number; endMs: number }[]): string {
  const active = windows.filter((window) => window.endMs > window.startMs);
  if (active.length === 0) return `volume=${openMixGain}`;
  const heard = active.map((window) => `between(t,${seconds(window.startMs)},${seconds(window.endMs)})`).join("+");
  return `volume=${dialogueMixGain}:enable='${heard}',volume=${openMixGain}:enable='not(${heard})'`;
}

function pushAudioInput(args: string[], file: string, loop: boolean): number {
  const index = args.filter((token) => token === "-i").length;
  if (loop) args.push("-stream_loop", "-1");
  args.push("-i", file);
  return index;
}

export function filmArguments(input: {
  inputs: readonly string[];
  width: number;
  height: number;
  outputPath: string;
  mix?: FilmMix;
  titles?: readonly FilmTitle[];
}): string[] {
  const args = ["-y"];
  for (const file of input.inputs) {
    args.push("-i", file);
  }

  const mix = input.mix;
  const speech = mix?.speech ?? [];
  const effectStarts =
    mix?.effectsFile && mix.effectStarts.length > 0 ? mix.effectStarts : [];
  const musicFile = mix?.musicFile ?? null;
  const roomFile = mix?.roomFile ?? null;
  const dialogue = mix?.dialogue ?? [];
  const speechIndexes = speech.map((entry) => pushAudioInput(args, entry.file, false));
  const musicIndex = musicFile ? pushAudioInput(args, musicFile, true) : null;
  const effectsIndex = effectStarts.length > 0 && mix?.effectsFile ? pushAudioInput(args, mix.effectsFile, false) : null;
  const roomIndex = roomFile ? pushAudioInput(args, roomFile, true) : null;
  const hasMixAudio = speechIndexes.length > 0 || musicIndex !== null || effectsIndex !== null || roomIndex !== null;

  const filters: string[] = [];
  const labels: string[] = [];
  const scale = gradeScale(input.width, input.height);
  const pictureAudio = hasMixAudio ? "apic" : "aout";
  input.inputs.forEach((_, index) => {
    const label = `v${index}`;
    filters.push(`[${index}:v]${scale}[${label}]`);
    labels.push(`[${label}][${index}:a]`);
  });
  filters.push(`${labels.join("")}concat=n=${input.inputs.length}:v=1:a=1[vout][${pictureAudio}]`);

  if (hasMixAudio) {
    const branches: string[] = [];
    filters.push(
      `[apic]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[apicf]`,
    );
    branches.push("[apicf]");
    speechIndexes.forEach((index, entry) => {
      const start = Math.max(0, Math.trunc(speech[entry]?.startMs ?? 0));
      const label = `sp${entry}`;
      filters.push(
        `[${index}:a]adelay=${start}|${start},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[${label}]`,
      );
      branches.push(`[${label}]`);
    });
    if (musicIndex !== null) {
      filters.push(
        `[${musicIndex}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,${duckedVolume(dialogue)}[music]`,
      );
      branches.push("[music]");
    }
    if (effectsIndex !== null) {
      const duck = duckedVolume(dialogue);
      if (effectStarts.length === 1) {
        const start = Math.max(0, Math.trunc(effectStarts[0] ?? 0));
        filters.push(
          `[${effectsIndex}:a]adelay=${start}|${start},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,${duck}[fx0]`,
        );
        branches.push("[fx0]");
      } else {
        const splitLabels = effectStarts.map((_, entry) => `[es${entry}]`).join("");
        filters.push(`[${effectsIndex}:a]asplit=${effectStarts.length}${splitLabels}`);
        effectStarts.forEach((startMs, entry) => {
          const start = Math.max(0, Math.trunc(startMs));
          filters.push(
            `[es${entry}]adelay=${start}|${start},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,${duck}[fx${entry}]`,
          );
          branches.push(`[fx${entry}]`);
        });
      }
    }
    if (roomIndex !== null) {
      filters.push(
        `[${roomIndex}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${roomMixGain}[room]`,
      );
      branches.push("[room]");
    }
    filters.push(
      `${branches.join("")}amix=inputs=${branches.length}:duration=first:dropout_transition=0:normalize=0[aout]`,
    );
  }

  filters.push(`[aout]${loudnormTarget}[anorm]`);

  let videoOut = "vout";
  const titleArgs: string[] = [];
  let drawnCount = 0;
  for (const title of input.titles ?? []) {
    const drawn = titleDrawtext(title);
    if (!drawn) continue;
    const label = `vt${drawnCount}`;
    drawnCount += 1;
    filters.push(`[${videoOut}]${drawn}[${label}]`);
    videoOut = label;
    titleArgs.push("drawtext", title.text);
  }

  args.push(
    "-filter_complex",
    filters.join(";"),
    "-map",
    `[${videoOut}]`,
    "-map",
    "[anorm]",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    ...volumeArguments(),
    ...titleArgs,
    input.outputPath,
  );
  return args;
}

export function posterArguments(filmPath: string, posterPath: string): string[] {
  return ["-y", "-i", filmPath, "-frames:v", "1", "-q:v", "2", posterPath];
}

export function spawnFfmpeg(
  args: readonly string[],
): Promise<{ ok: true } | { ok: false; message: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: true } | { ok: false; message: string }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const child = spawn("ffmpeg", commandArguments(args), { shell: false, windowsHide: true, stdio: "ignore" });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({
        ok: false,
        message: error.code === "ENOENT" ? ffmpegMissingMessage : filmStitchFailedMessage,
      });
    });
    child.on("close", (code) => {
      finish(code === 0 ? { ok: true } : { ok: false, message: filmStitchFailedMessage });
    });
  });
}
