import { expect, test } from "vitest";
import { grokVideo } from "../../../src/lib/grok/client";
import { enqueue } from "../../../src/lib/jobs/enqueue";
import { generateOffCameraSpeech, speechConfirmCopy } from "../../../src/lib/jobs/speech";
import { planRequiredMessage } from "../../../src/lib/jobs/generation-gate";
import {
  buildShotPrompt,
  buildShotSpeech,
  shotVideoPrompt,
  type ShotSpeechLine,
} from "../../../src/lib/prompts/build";
import { episodeDoneGaps, episodeReadyToFinish } from "../../../src/lib/shots/done";

const scene = "Room \u00B7 Day";
const description = "Sub-shot 1. Ada stands by the window.\nSub-shot 2. The door stays shut.";

function line(
  id: string,
  text: string,
  delivery: ShotSpeechLine["delivery"],
): ShotSpeechLine {
  return {
    id,
    speaker: "Ada",
    text,
    delivery,
    speechNote: "short sentences, never shouts.",
    speechSample: "",
  };
}

test("an on-camera line stays in the clip and a voice-over becomes one speech request", async () => {
  const picture = buildShotPrompt(description, 8000, ["Ada"], scene, []);
  const lines = [line("on", "Wait.", "on_camera"), line("vo", "I left.", "vo")];
  const speech = buildShotSpeech(lines);
  const prompt = shotVideoPrompt(picture, lines);

  expect(speech.spokenBlock).toBe(
    ["Speak these lines in the clip. Match the mouth to the words.", "Ada, speech: short sentences, never shouts.", "Ada: Wait."].join(
      "\n",
    ),
  );
  expect(speech.silenceBlock).toBe("Do not show a mouth speaking. These lines are not in the picture.");
  expect(speech.audio).toBe(true);
  expect(prompt).toContain("Wait.");
  expect(prompt).not.toContain("I left.");
  expect(speech.speechRequests).toHaveLength(1);
  expect(speech.speechRequests[0]?.body.text).toBe("I left.");
  expect(speech.speechRequests[0]?.url.endsWith("/tts")).toBe(true);
  expect(JSON.stringify(speech.speechRequests)).not.toContain("voice_id");
  expect(JSON.stringify(speech.speechRequests)).not.toContain("lipsync");
  expect(JSON.stringify(speech.speechRequests)).not.toContain("eleven");

  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input));
    const body = JSON.parse(String(init?.body)) as { generate_audio?: boolean; prompt?: string };
    expect(body.generate_audio).toBe(true);
    expect(body.prompt).toContain("Wait.");
    expect(body.prompt).not.toContain("I left.");
    return Response.json({ data: [{ url: "https://cdn.example/clip.mp4" }] });
  }) as typeof fetch;
  await grokVideo("test-grok-key", prompt, fetchImpl, { audio: speech.audio });
  expect(calls[0]?.endsWith("/videos/generations")).toBe(true);
  expect(calls[0]).not.toContain("lipsync");

  const rows: string[] = [];
  const refused = await enqueue(
    { organizationId: "org-1", stage: "lipsync" },
    {
      insert: async (row) => {
        rows.push(row.stage);
      },
    },
  );
  expect(refused).toEqual({ ok: false, message: "Grok has no lip-sync model." });
  expect(rows).toEqual([]);
});

test("off-screen and phone lines stay out of the picture and each gets one speech request", () => {
  const picture = buildShotPrompt(description, 8000, ["Ada"], scene, []);
  const lines = [line("os", "Open it.", "os"), line("phone", "Call me.", "phone")];
  const speech = buildShotSpeech(lines);
  const prompt = shotVideoPrompt(picture, lines);
  expect(speech.spokenBlock).toBe("");
  expect(speech.audio).toBe(false);
  expect(prompt).not.toContain("Open it.");
  expect(prompt).not.toContain("Call me.");
  expect(prompt).toContain("Do not show a mouth speaking.");
  expect(speech.speechRequests.map((request) => request.body.text)).toEqual(["Open it.", "Call me."]);
  expect(speech.speechRequests.every((request) => request.url.endsWith("/tts"))).toBe(true);
});

test("a shot with no lines keeps the picture prompt and asks for no speech", () => {
  const picture = buildShotPrompt(description, 8000, ["Ada"], scene, []);
  expect(shotVideoPrompt(picture, [])).toBe(picture);
  expect(buildShotSpeech([]).spokenBlock).toBe("");
  expect(buildShotSpeech([]).speechRequests).toEqual([]);
  expect(buildShotSpeech([]).audio).toBe(false);
});

test("an episode is done only when on-camera clips and off-camera speech are stored", () => {
  const blocked = episodeDoneGaps([
    {
      id: "shot-on",
      videoOutput: null,
      lines: [
        { id: "on", delivery: "on_camera", speechOutput: null },
        { id: "vo", delivery: "vo", speechOutput: null },
      ],
    },
    { id: "broll", videoOutput: null, lines: [] },
  ]);
  expect(blocked.shotsMissingClip).toEqual(["shot-on"]);
  expect(blocked.linesMissingSpeech).toEqual(["vo"]);
  expect(episodeReadyToFinish([
    {
      id: "shot-on",
      videoOutput: "clip.mp4",
      lines: [
        { id: "on", delivery: "on_camera", speechOutput: null },
        { id: "vo", delivery: "vo", speechOutput: "stem" },
      ],
    },
  ])).toBe(true);
});

test("speech confirm has no credit price and a missing plan inserts no job", async () => {
  expect(speechConfirmCopy).toBe("xAI bills your Grok account.");
  expect(speechConfirmCopy).not.toMatch(/credit|\$/i);

  const requests = buildShotSpeech([line("vo", "I left.", "vo")]).speechRequests;
  const rows: string[] = [];
  let fetches = 0;
  const blocked = await generateOffCameraSpeech(
    { organizationId: "org-1", requests, confirmed: true },
    {
      assertAllowed: async () => ({ ok: false, message: planRequiredMessage }),
      insert: async (row) => {
        rows.push(row.stage);
      },
      fetchImpl: (async () => {
        fetches += 1;
        return new Response("no");
      }) as typeof fetch,
    },
  );
  expect(blocked).toEqual({ ok: false, message: "A plan is required." });
  expect(rows).toEqual([]);
  expect(fetches).toBe(0);

  const unconfirmed = await generateOffCameraSpeech(
    { organizationId: "org-1", requests, confirmed: false },
    {
      insert: async (row) => {
        rows.push(row.stage);
      },
      fetchImpl: (async () => {
        fetches += 1;
        return new Response("no");
      }) as typeof fetch,
    },
  );
  expect(unconfirmed).toEqual({ ok: false, message: speechConfirmCopy });
  expect(fetches).toBe(0);
});

test("an allowed voice-over posts to /tts and stores the clip without a foreign voice", async () => {
  const requests = buildShotSpeech([line("vo", "I left.", "vo")]).speechRequests;
  const calls: Array<{ url: string; body: string; authorization: string }> = [];
  const rows: Array<{ stage: string; creditCharge?: number }> = [];
  const stems: string[] = [];
  const secret = "test-grok-key";
  const result = await generateOffCameraSpeech(
    { organizationId: "org-1", requests, confirmed: true },
    {
      assertAllowed: async () => ({ ok: true }),
      openKey: async () => ({ ok: true, secret }),
      insert: async (row) => {
        rows.push({ stage: row.stage, creditCharge: row.creditCharge });
      },
      saveLine: async (_lineId, output) => {
        stems.push(output);
      },
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = String(init?.body ?? "");
        calls.push({
          url: String(input),
          body,
          authorization: new Headers(init?.headers).get("authorization") ?? "",
        });
        return new Response(Uint8Array.from([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        });
      }) as typeof fetch,
    },
  );
  expect(result.ok).toBe(true);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url.endsWith("/tts")).toBe(true);
  expect(calls[0]?.url).not.toContain("lipsync");
  expect(calls[0]?.body).toContain("I left.");
  expect(calls[0]?.body).not.toContain("voice_id");
  expect(calls[0]?.body).not.toContain(secret);
  expect(calls[0]?.authorization).toBe(`Bearer ${secret}`);
  expect(rows).toEqual([{ stage: "voice", creditCharge: 0 }]);
  expect(stems).toHaveLength(1);
  expect(stems[0]).not.toContain(secret);
});
