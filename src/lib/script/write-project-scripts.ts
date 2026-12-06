import { grokText, grokTextStream, scriptGrokTimeoutMs, type GrokCall } from "../grok/client";
import type { GrokStreamPhase } from "../grok/response-stream";
import { grokKeyRequiredMessage } from "../jobs/generation-gate";
import { blankSourceMessage } from "../projects/source-text";
import type { ScriptFactLine, ScriptSlice } from "./professional-prompt";
import {
  episodePlanPrompt,
  locateEpisodeSlices,
  parseEpisodePlan,
  parseProfessionalScript,
  professionalScriptPrompt,
  sourceFitsOneEpisode,
  splitMarkedSource,
} from "./professional-prompt";
import { type ProjectScriptJobState, type StoredScriptSlice } from "./project-script-job";

export const planUnreadableMessage = "The episode split could not be read. Try again.";

export const scriptUnreadableMessage = "The script could not be read. Try again.";

export const tooManyEpisodesMessage =
  "This source needs more than 40 episodes. Split it and create another project.";

const maxEpisodes = 40;

export type ProjectScriptEpisode = {
  id: string;
  position: number;
  script: string;
  rawText: string;
  title: string;
};

export type WriteProjectScriptsDeps = {
  grokText: typeof grokText;
  streamText?: typeof grokTextStream;
  openKey: () => Promise<{ ok: true; secret: string } | { ok: false }>;
  addEpisode: (seasonId: string) => Promise<string | null>;
  saveEpisode: (
    episodeId: string,
    fields: { script?: string; rawText?: string; title?: string },
  ) => Promise<boolean>;
  saveFact: (episodeId: string, fact: ScriptFactLine) => Promise<boolean>;
  updateJob: (
    job: ProjectScriptJobState & {
      status: "running" | "succeeded" | "failed";
      failureReason: string | null;
    },
  ) => Promise<void>;
};

type ResolvedSlice = ScriptSlice & { start: number; end: number };

type WriteResult =
  | { ok: true; titles: string[] }
  | { ok: false; message: string; titles: string[] };

function episodeCount(json: string): number | null {
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const episodes = (payload as { episodes?: unknown }).episodes;
  return Array.isArray(episodes) ? episodes.length : null;
}

function bounds(source: string, slices: readonly ScriptSlice[]): ResolvedSlice[] {
  let cursor = 0;
  return slices.map((slice) => {
    const start = source.indexOf(slice.text, cursor);
    if (start < 0) return { ...slice, start: cursor, end: cursor };
    const end = start + slice.text.length;
    cursor = end;
    return { ...slice, start, end };
  });
}

function titlesOf(slices: readonly { title: string }[]): string[] {
  return slices.map((slice) => slice.title);
}

async function writeOneScript(
  deps: WriteProjectScriptsDeps,
  key: string,
  prompt: string,
  onPhase: (phase: GrokStreamPhase) => Promise<void>,
): Promise<GrokCall> {
  if (deps.streamText) return deps.streamText(key, prompt, fetch, scriptGrokTimeoutMs, onPhase);
  return deps.grokText(key, prompt, fetch, scriptGrokTimeoutMs);
}

async function resolveSlices(
  source: string,
  episodes: readonly ProjectScriptEpisode[],
  stored: readonly StoredScriptSlice[],
  deps: WriteProjectScriptsDeps,
  secretFor: () => Promise<string | null>,
): Promise<{ ok: true; slices: ResolvedSlice[] } | { ok: false; message: string }> {
  const marked = splitMarkedSource(source);
  if (marked) {
    if (marked.length > maxEpisodes) return { ok: false, message: tooManyEpisodesMessage };
    if (stored.length > 0) {
      return {
        ok: true,
        slices: stored.map((slice) => ({
          title: slice.title,
          text: source.slice(slice.start, slice.end),
          start: slice.start,
          end: slice.end,
        })),
      };
    }
    return { ok: true, slices: bounds(source, marked) };
  }

  if (sourceFitsOneEpisode(source)) {
    return { ok: true, slices: bounds(source, [{ title: "Episode 1", text: source }]) };
  }

  if (stored.length > 0) {
    if (stored.length > maxEpisodes) return { ok: false, message: tooManyEpisodesMessage };
    return {
      ok: true,
      slices: stored.map((slice) => ({
        title: slice.title,
        text: source.slice(slice.start, slice.end),
        start: slice.start,
        end: slice.end,
      })),
    };
  }

  const filled = episodes.filter((episode) => episode.rawText.trim() !== "");
  if (filled.length > 0 && filled.length === episodes.length) {
    if (filled.length > maxEpisodes) return { ok: false, message: tooManyEpisodesMessage };
    const located = bounds(
      source,
      filled.map((episode) => ({ title: episode.title, text: episode.rawText })),
    );
    if (located.some((slice) => slice.end <= slice.start)) {
      return { ok: false, message: planUnreadableMessage };
    }
    return { ok: true, slices: located };
  }

  const secret = await secretFor();
  if (secret === null) return { ok: false, message: grokKeyRequiredMessage };
  const planned = await deps.grokText(secret, episodePlanPrompt(source), fetch, scriptGrokTimeoutMs);
  if (!planned.ok || planned.output === null || planned.output.trim() === "") {
    return { ok: false, message: planUnreadableMessage };
  }
  const count = episodeCount(planned.output);
  if (count !== null && count > maxEpisodes) return { ok: false, message: tooManyEpisodesMessage };
  const plan = parseEpisodePlan(planned.output);
  if (!plan.ok) return { ok: false, message: planUnreadableMessage };
  const located = locateEpisodeSlices(source, plan.episodes);
  if (!located.ok) return { ok: false, message: planUnreadableMessage };
  if (located.slices.length > maxEpisodes) return { ok: false, message: tooManyEpisodesMessage };
  return { ok: true, slices: bounds(source, located.slices) };
}

export async function writeProjectScripts(
  input: {
    sourceText: string;
    seasonId: string;
    worldRules: string;
    packBody: string | null;
    episodes: ProjectScriptEpisode[];
    job: ProjectScriptJobState;
  },
  deps: WriteProjectScriptsDeps,
): Promise<WriteResult> {
  if (input.sourceText.trim() === "") {
    await deps.updateJob({ ...input.job, status: "failed", failureReason: blankSourceMessage });
    return { ok: false, message: blankSourceMessage, titles: [] };
  }

  let secret: string | null = null;
  async function secretFor(): Promise<string | null> {
    if (secret !== null) return secret;
    const opened = await deps.openKey();
    if (!opened.ok) return null;
    secret = opened.secret;
    return secret;
  }

  const resolved = await resolveSlices(input.sourceText, input.episodes, input.job.slices, deps, secretFor);
  if (!resolved.ok) {
    await deps.updateJob({ ...input.job, status: "failed", failureReason: resolved.message });
    return { ok: false, message: resolved.message, titles: [] };
  }

  const live = [...input.episodes].sort((left, right) => left.position - right.position);
  const chosen: ProjectScriptEpisode[] = [];
  const storedMatches =
    input.job.slices.length > 0 && input.job.slices.length === resolved.slices.length;
  if (storedMatches) {
    const byId = new Map(live.map((episode) => [episode.id, episode]));
    for (const slice of input.job.slices) {
      const episode = byId.get(slice.episodeId);
      if (!episode) {
        await deps.updateJob({
          ...input.job,
          status: "failed",
          failureReason: scriptUnreadableMessage,
        });
        return { ok: false, message: scriptUnreadableMessage, titles: titlesOf(resolved.slices) };
      }
      chosen.push(episode);
    }
  } else {
    while (live.length < resolved.slices.length) {
      const id = await deps.addEpisode(input.seasonId);
      if (id === null) {
        await deps.updateJob({
          ...input.job,
          status: "failed",
          failureReason: scriptUnreadableMessage,
        });
        return { ok: false, message: scriptUnreadableMessage, titles: titlesOf(resolved.slices) };
      }
      live.push({
        id,
        position: (live[live.length - 1]?.position ?? 0) + 1,
        script: "",
        rawText: "",
        title: "",
      });
    }
    chosen.push(...live.slice(0, resolved.slices.length));
  }

  const stored: StoredScriptSlice[] = chosen.map((episode, index) => {
    const slice = resolved.slices[index];
    return {
      episodeId: episode?.id ?? "",
      title: slice?.title ?? "",
      start: slice?.start ?? 0,
      end: slice?.end ?? 0,
    };
  });

  const failed = async (message: string, episodeIndex: number): Promise<WriteResult> => {
    await deps.updateJob({
      ...input.job,
      slices: stored,
      episodeIndex,
      episodeCount: resolved.slices.length,
      status: "failed",
      failureReason: message,
    });
    return { ok: false, message, titles: titlesOf(resolved.slices) };
  };

  await deps.updateJob({
    ...input.job,
    slices: stored,
    episodeIndex: 1,
    episodeCount: resolved.slices.length,
    grok: null,
    status: "running",
    failureReason: null,
  });

  for (let index = 0; index < chosen.length; index += 1) {
    const episode = chosen[index];
    const slice = resolved.slices[index];
    if (!episode || !slice) return failed(scriptUnreadableMessage, index + 1);
    const seeded = await deps.saveEpisode(episode.id, { rawText: slice.text, title: slice.title });
    if (!seeded) return failed(scriptUnreadableMessage, index + 1);
  }

  for (let index = 0; index < chosen.length; index += 1) {
    const episode = chosen[index];
    const slice = resolved.slices[index];
    if (!episode || !slice) return failed(scriptUnreadableMessage, index + 1);
    await deps.updateJob({
      ...input.job,
      slices: stored,
      episodeIndex: index + 1,
      episodeCount: resolved.slices.length,
      grok: null,
      status: "running",
      failureReason: null,
    });
    if (episode.script.trim() !== "") continue;
    const key = await secretFor();
    if (key === null) return failed(grokKeyRequiredMessage, index + 1);
    const prompt = professionalScriptPrompt(slice.text, {
      worldRules: input.worldRules,
      packBody: input.packBody,
    });
    const running = {
      ...input.job,
      slices: stored,
      episodeIndex: index + 1,
      episodeCount: resolved.slices.length,
      status: "running" as const,
      failureReason: null,
    };
    const written = await writeOneScript(deps, key, prompt, async (phase) => {
      await deps.updateJob({ ...running, grok: phase });
    });
    if (!written.ok) return failed(written.message, index + 1);
    if (written.output === null || written.output.trim() === "") {
      return failed(scriptUnreadableMessage, index + 1);
    }
    const parsed = parseProfessionalScript(written.output);
    if (!parsed.ok) return failed(scriptUnreadableMessage, index + 1);
    for (const fact of parsed.facts) {
      if (fact.subject.trim() === "" || fact.statement.trim() === "") continue;
      const savedFact = await deps.saveFact(episode.id, fact);
      if (!savedFact) return failed(scriptUnreadableMessage, index + 1);
    }
    const saved = await deps.saveEpisode(episode.id, { script: parsed.script });
    if (!saved) return failed(scriptUnreadableMessage, index + 1);
    episode.script = parsed.script;
  }

  await deps.updateJob({
    ...input.job,
    slices: stored,
    episodeIndex: resolved.slices.length,
    episodeCount: resolved.slices.length,
    grok: null,
    status: "succeeded",
    failureReason: null,
  });
  return { ok: true, titles: titlesOf(resolved.slices) };
}
