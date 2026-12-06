import { expect, test, vi } from "vitest";
import { scriptGrokTimeoutMs, type GrokCall } from "../../../src/lib/grok/client";
import { gateUploadedSource } from "../../../src/lib/projects/extract-source";
import { gateSourceCreate } from "../../../src/lib/projects/source-text";
import { episodePlanPrompt, singleEpisodeMaxChars } from "../../../src/lib/script/professional-prompt";
import { emptyProjectScriptJob } from "../../../src/lib/script/project-script-job";
import {
  planUnreadableMessage,
  tooManyEpisodesMessage,
  writeProjectScripts,
  type ProjectScriptEpisode,
  type WriteProjectScriptsDeps,
} from "../../../src/lib/script/write-project-scripts";

const readableScript = "## S01 | INT · Room | Dusk\nShe waits.\n";

function readableCall(): GrokCall {
  return { ok: true, modelId: "grok-4.7", usage: null, output: readableScript };
}

function writerDeps(
  grokText: WriteProjectScriptsDeps["grokText"],
  extra?: Partial<WriteProjectScriptsDeps>,
): WriteProjectScriptsDeps {
  return {
    grokText,
    openKey: async () => ({ ok: true, secret: "test-secret" }),
    addEpisode: async () => "ep-2",
    saveEpisode: async () => true,
    saveFact: async () => true,
    updateJob: async () => undefined,
    ...extra,
  };
}

const episodeOne: ProjectScriptEpisode = {
  id: "ep-1",
  position: 1,
  script: "",
  rawText: "",
  title: "Episode 1",
};

test("two episode headings yield two slice titles and do not request a plan", async () => {
  const source = "Episode 1 Night\nThe train stops.\n\nEpisode 2 Day\nThe door opens.\n";
  const prompts: string[] = [];
  const timeouts: Array<number | undefined> = [];
  const result = await writeProjectScripts(
    {
      sourceText: source,
      seasonId: "season-1",
      worldRules: "No gods.",
      packBody: "Keep the night.",
      episodes: [episodeOne],
      job: emptyProjectScriptJob("project-1"),
    },
    writerDeps(async (_secret, prompt, _fetchImpl, timeoutMs) => {
      prompts.push(prompt);
      timeouts.push(timeoutMs);
      return readableCall();
    }),
  );

  expect(result).toEqual({ ok: true, titles: ["Night", "Day"] });
  expect(prompts).toHaveLength(2);
  expect(prompts.some((prompt) => prompt === episodePlanPrompt(source))).toBe(false);
  expect(timeouts).toEqual([scriptGrokTimeoutMs, scriptGrokTimeoutMs]);
  expect(prompts[0]).toContain("The train stops.");
  expect(prompts[1]).toContain("The door opens.");
  expect(prompts[0]).toContain("No gods.");
  expect(prompts[0]).toContain("Keep the night.");
});

test("an empty extraction is the no-text sentence and does not call create_project", async () => {
  const create_project = vi.fn();
  const result = await gateUploadedSource(
    { name: "novel.txt", bytes: new Uint8Array() },
    create_project,
  );
  expect(result).toEqual({ ok: false, message: "This file has no text to read." });
  expect(create_project).not.toHaveBeenCalled();
});

test("a source of 400001 characters is the too-long sentence and does not call create_project", async () => {
  const create_project = vi.fn(async () => ({ ok: true as const, id: "project-1" }));
  const result = await gateSourceCreate("a".repeat(400_001), {
    assertAllowed: async () => ({ ok: true }),
    createProject: create_project,
  });
  expect(result).toEqual({
    ok: false,
    status: 400,
    message: "This novel is too long for one project. Split it into parts.",
  });
  expect(create_project).not.toHaveBeenCalled();
});

test("a refused plan does not call create_project", async () => {
  const create_project = vi.fn();
  const result = await gateSourceCreate("Episode 1 Night\nHello.", {
    assertAllowed: async () => ({ ok: false, message: "A plan is required." }),
    createProject: create_project,
  });
  expect(result).toEqual({ ok: false, status: 409, message: "A plan is required." });
  expect(create_project).not.toHaveBeenCalled();
});

test("a short story with no episode headings is one episode and does not request a plan", async () => {
  const source = "The train leaves at dusk. Nobody speaks.";
  const prompts: string[] = [];
  const added: string[] = [];
  const result = await writeProjectScripts(
    {
      sourceText: source,
      seasonId: "season-1",
      worldRules: "",
      packBody: null,
      episodes: [{ id: "ep-1", position: 1, script: "", rawText: "", title: "Episode 1" }],
      job: emptyProjectScriptJob("project-1"),
    },
    writerDeps(
      async (_secret, prompt) => {
        prompts.push(prompt);
        return readableCall();
      },
      {
        addEpisode: async (seasonId) => {
          added.push(seasonId);
          return "ep-2";
        },
      },
    ),
  );
  expect(result).toEqual({ ok: true, titles: ["Episode 1"] });
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain(source);
  expect(prompts.some((prompt) => prompt === episodePlanPrompt(source))).toBe(false);
  expect(added).toEqual([]);
});

test("a short story keeps one episode when an earlier plan stored several slices", async () => {
  const source = "The train leaves at dusk. Nobody speaks.";
  const prompts: string[] = [];
  const added: string[] = [];
  const result = await writeProjectScripts(
    {
      sourceText: source,
      seasonId: "season-1",
      worldRules: "",
      packBody: null,
      episodes: [
        { id: "ep-1", position: 1, script: "", rawText: "", title: "Episode 1" },
        { id: "ep-2", position: 2, script: "", rawText: "slice", title: "Two" },
      ],
      job: {
        kind: "project-scripts",
        projectId: "project-1",
        episodeIndex: 1,
        episodeCount: 2,
        slices: [
          { episodeId: "ep-1", title: "One", start: 0, end: 4 },
          { episodeId: "ep-2", title: "Two", start: 4, end: 8 },
        ],
        grok: null,
      },
    },
    writerDeps(
      async (_secret, prompt) => {
        prompts.push(prompt);
        return readableCall();
      },
      {
        addEpisode: async (seasonId) => {
          added.push(seasonId);
          return "ep-3";
        },
      },
    ),
  );
  expect(result).toEqual({ ok: true, titles: ["Episode 1"] });
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain(source);
  expect(added).toEqual([]);
});

function novelSource(seed: string): string {
  const unit = `${seed}\n`;
  return unit.repeat(Math.ceil((singleEpisodeMaxChars + 1) / unit.length));
}

test("an unreadable plan saves no script", async () => {
  const source = novelSource("The train leaves at dusk. Nobody speaks.");
  const scripts: string[] = [];
  const prompts: string[] = [];
  const result = await writeProjectScripts(
    {
      sourceText: source,
      seasonId: "season-1",
      worldRules: "",
      packBody: null,
      episodes: [episodeOne],
      job: emptyProjectScriptJob("project-1"),
    },
    writerDeps(
      async (_secret, prompt, _fetchImpl, timeoutMs) => {
        prompts.push(prompt);
        expect(timeoutMs).toBe(scriptGrokTimeoutMs);
        return { ok: true, modelId: "grok-4.7", usage: null, output: "not json" };
      },
      {
        saveEpisode: async (_episodeId, fields) => {
          if (fields.script) scripts.push(fields.script);
          return true;
        },
      },
    ),
  );
  expect(prompts).toEqual([episodePlanPrompt(source)]);
  expect(scripts).toEqual([]);
  expect(result).toEqual({ ok: false, message: planUnreadableMessage, titles: [] });
});

test("more than 40 planned episodes fails before a script is saved", async () => {
  const scripts: string[] = [];
  const episodes = Array.from({ length: 41 }, (_, index) => ({
    title: `Part ${index + 1}`,
    start: "night",
    end: "night",
  }));
  const result = await writeProjectScripts(
    {
      sourceText: novelSource("One long night."),
      seasonId: "season-1",
      worldRules: "",
      packBody: null,
      episodes: [episodeOne],
      job: emptyProjectScriptJob("project-1"),
    },
    writerDeps(async () => ({
      ok: true,
      modelId: "grok-4.7",
      usage: null,
      output: JSON.stringify({ episodes }),
    }), {
      saveEpisode: async (_episodeId, fields) => {
        if (fields.script) scripts.push(fields.script);
        return true;
      },
    }),
  );
  expect(scripts).toEqual([]);
  expect(result).toMatchObject({ ok: false, message: tooManyEpisodesMessage, titles: [] });
});

test("stored slices fill only an empty script and do not request a plan", async () => {
  const source = `abcdefghij${"x".repeat(singleEpisodeMaxChars)}`;
  const prompts: string[] = [];
  const added: string[] = [];
  const scripts: string[] = [];
  const result = await writeProjectScripts(
    {
      sourceText: source,
      seasonId: "season-1",
      worldRules: "",
      packBody: null,
      episodes: [
        {
          id: "ep-1",
          position: 1,
          script: "## S01 | INT · Room | Dusk\nAlready.\n",
          rawText: "abcde",
          title: "One",
        },
        { id: "ep-2", position: 2, script: "", rawText: "fghij", title: "Two" },
      ],
      job: {
        kind: "project-scripts",
        projectId: "project-1",
        episodeIndex: 2,
        episodeCount: 2,
        slices: [
          { episodeId: "ep-1", title: "One", start: 0, end: 5 },
          { episodeId: "ep-2", title: "Two", start: 5, end: 10 },
        ],
        grok: null,
      },
    },
    writerDeps(
      async (_secret, prompt) => {
        prompts.push(prompt);
        return readableCall();
      },
      {
        addEpisode: async (seasonId) => {
          added.push(seasonId);
          return "ep-extra";
        },
        saveEpisode: async (episodeId, fields) => {
          if (fields.script) scripts.push(`${episodeId}:${fields.script}`);
          return true;
        },
      },
    ),
  );

  expect(result).toMatchObject({ ok: true, titles: ["One", "Two"] });
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain("fghij");
  expect(prompts.some((prompt) => prompt === episodePlanPrompt(source))).toBe(false);
  expect(added).toEqual([]);
  expect(scripts).toHaveLength(1);
  expect(scripts[0]).toContain("ep-2:");
});

test("a script write follows the Grok stream and finishes when the response completes", async () => {
  const phases: string[] = [];
  const grokCalls: string[] = [];
  const result = await writeProjectScripts(
    {
      sourceText: "The train leaves at dusk.",
      seasonId: "season-1",
      worldRules: "",
      packBody: null,
      episodes: [{ id: "ep-1", position: 1, script: "", rawText: "", title: "Episode 1" }],
      job: emptyProjectScriptJob("project-1"),
    },
    writerDeps(
      async () => {
        grokCalls.push("text");
        return readableCall();
      },
      {
        streamText: async (_secret, _prompt, _fetchImpl, timeoutMs, onPhase) => {
          expect(timeoutMs).toBe(scriptGrokTimeoutMs);
          await onPhase("thinking");
          phases.push("thinking");
          await onPhase("writing");
          phases.push("writing");
          return readableCall();
        },
      },
    ),
  );
  expect(grokCalls).toEqual([]);
  expect(phases).toEqual(["thinking", "writing"]);
  expect(result.ok).toBe(true);
});
