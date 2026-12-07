import {
  emptyResponseStream,
  noteResponseEvent,
  parseSseFrames,
  type GrokStreamPhase,
} from "./response-stream";

export const XAI_API_BASE = "https://api.x.ai/v1";

export const grokTextModel = "grok-4.7";
export const grokImageModel = "grok-imagine-image-2.0";
export const grokVideoModel = "grok-imagine-video-1.5";
export const grokSpeechModel = "grok-tts";

export const rejectedGrokKeyJobMessage = "xAI rejected the Grok key.";
export const grokRequestFailedMessage = "The Grok request failed.";
export const promptRefusedLead = "This prompt was refused.";
export const grokImageModeratedMessage =
  "xAI rejected this picture. Change the clothes in the picture prompt and try again.";

const refusalReasonLimit = 240;

export function referenceSheetPrompt(prompt: string): string {
  return `${prompt.trim()}\nFor this reference sheet, wear a plain long-sleeve shirt and full-length trousers. No underwear, no sleepwear, no bare midriff, and no suggestive pose.`;
}

export type GrokJobPatch = {
  model_id: string;
  usage: unknown | null;
  status: "succeeded" | "failed" | "recoverable";
  failure_reason: string | null;
  output_text: string | null;
};

export type GrokCall =
  | {
      ok: true;
      modelId: string;
      usage: unknown | null;
      output: string | null;
    }
  | {
      ok: false;
      modelId: string;
      usage: null;
      output: null;
      message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readUsage(payload: unknown): unknown | null {
  if (!isRecord(payload) || !Object.hasOwn(payload, "usage")) return null;
  const usage = payload.usage;
  if (usage === null || typeof usage !== "object") return null;
  return usage;
}

function readText(payload: unknown): string | null {
  const direct = isRecord(payload) && typeof payload.output_text === "string" ? payload.output_text.trim() : "";
  if (!isRecord(payload) || !Array.isArray(payload.output)) return direct === "" ? null : direct;
  const parts: string[] = [];
  for (const item of payload.output) {
    if (!isRecord(item) || item.type === "reasoning") continue;
    if (typeof item.content === "string" && item.content.trim() !== "") parts.push(item.content);
    if (!Array.isArray(item.content)) continue;
    for (const block of item.content) {
      if (!isRecord(block) || typeof block.text !== "string") continue;
      parts.push(block.text);
    }
  }
  const fromItems = parts.join("").trim();
  const text = fromItems !== "" ? fromItems : direct;
  return text === "" ? null : text;
}

function readMedia(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  if (isRecord(payload.video) && typeof payload.video.url === "string" && payload.video.url.trim() !== "") {
    return payload.video.url;
  }
  if (typeof payload.url === "string" && payload.url.trim() !== "") return payload.url;
  if (!Array.isArray(payload.data) || !isRecord(payload.data[0])) return null;
  const first = payload.data[0];
  if (typeof first.url === "string" && first.url.trim() !== "") return first.url;
  if (typeof first.b64_json === "string" && first.b64_json.trim() !== "") return first.b64_json;
  return null;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function jsonMessage(text: string): string | null {
  try {
    const payload: unknown = JSON.parse(text);
    if (!isRecord(payload)) return null;
    if (typeof payload.message === "string") return payload.message;
    if (typeof payload.error === "string") return payload.error;
    if (isRecord(payload.error) && typeof payload.error.message === "string") return payload.error.message;
    return null;
  } catch {
    return null;
  }
}

function refusalAnnouncement(sentence: string): boolean {
  const normalized = sentence.toLowerCase().replace(/[.!?]+$/g, "").trim();
  return (
    normalized === "the prompt was refused" ||
    normalized === "this prompt was refused" ||
    normalized === "prompt was refused"
  );
}

export function promptWasRefused(text: string): boolean {
  return /\bprompt\b/i.test(text) && /\brefus/i.test(text);
}

export function refusalFailureReason(text: string): string {
  const flat = collapse(jsonMessage(text) ?? text);
  const parts = flat
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part !== "" && !refusalAnnouncement(part));
  const sentence = (parts[0] ?? "").slice(0, 180).trim();
  const combined = sentence === "" ? promptRefusedLead : `${promptRefusedLead} ${sentence}`;
  return combined.length <= refusalReasonLimit ? combined : combined.slice(0, refusalReasonLimit).trimEnd();
}

function moderatedText(text: string): boolean {
  try {
    const payload: unknown = JSON.parse(text);
    return isRecord(payload) && payload.code === "imagine:content-moderated";
  } catch {
    return false;
  }
}

async function errorText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

function providerFailureMessage(text: string): string {
  if (moderatedText(text)) return grokImageModeratedMessage;
  if (promptWasRefused(text)) return refusalFailureReason(text);
  return grokRequestFailedMessage;
}

async function postJson(
  secret: string,
  path: string,
  model: string,
  body: Record<string, unknown>,
  readOutput: (payload: unknown) => string | null,
  fetchImpl: typeof fetch,
  timeoutMs = 60_000,
): Promise<GrokCall> {
  let response: Response;
  try {
    response = await fetchImpl(`${XAI_API_BASE}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { ok: false, modelId: model, usage: null, output: null, message: grokRequestFailedMessage };
  }

  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => undefined);
    return { ok: false, modelId: model, usage: null, output: null, message: rejectedGrokKeyJobMessage };
  }

  if (!response.ok) {
    const text = await errorText(response);
    return {
      ok: false,
      modelId: model,
      usage: null,
      output: null,
      message: providerFailureMessage(text),
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, modelId: model, usage: null, output: null, message: grokRequestFailedMessage };
  }

  return {
    ok: true,
    modelId: model,
    usage: readUsage(payload),
    output: readOutput(payload),
  };
}

export function patchFromGrok(result: GrokCall): GrokJobPatch {
  if (!result.ok) {
    return {
      model_id: result.modelId,
      usage: null,
      status: "failed",
      failure_reason: result.message,
      output_text: null,
    };
  }
  if (result.output !== null && promptWasRefused(result.output)) {
    return {
      model_id: result.modelId,
      usage: null,
      status: "failed",
      failure_reason: refusalFailureReason(result.output),
      output_text: null,
    };
  }
  if (result.output === null || result.output.trim() === "") {
    return {
      model_id: result.modelId,
      usage: result.usage,
      status: "failed",
      failure_reason: grokRequestFailedMessage,
      output_text: null,
    };
  }
  return {
    model_id: result.modelId,
    usage: result.usage,
    status: "succeeded",
    failure_reason: null,
    output_text: result.output,
  };
}

/** grok-4.7 reasons before it writes. Hobby functions stop at 300s, so the call must end with time left to save. */
export const scriptGrokTimeoutMs = 270_000;

export function grokText(
  secret: string,
  prompt: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 60_000,
): Promise<GrokCall> {
  return postJson(
    secret,
    "/responses",
    grokTextModel,
    { model: grokTextModel, input: prompt },
    readText,
    fetchImpl,
    timeoutMs,
  );
}

function failedText(message: string): GrokCall {
  return { ok: false, modelId: grokTextModel, usage: null, output: null, message };
}

async function reportPhase(
  state: { phase: GrokStreamPhase | null },
  reported: GrokStreamPhase | null,
  onPhase: (phase: GrokStreamPhase) => Promise<void>,
): Promise<GrokStreamPhase | null> {
  if (state.phase === null || state.phase === reported) return reported;
  await onPhase(state.phase);
  return state.phase;
}

/** Stream a script write. `response.completed` is the finish signal. The timeout only stops a dead connection. */
export async function grokTextStream(
  secret: string,
  prompt: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  onPhase: (phase: GrokStreamPhase) => Promise<void>,
): Promise<GrokCall> {
  let response: Response;
  try {
    response = await fetchImpl(`${XAI_API_BASE}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: grokTextModel, input: prompt, stream: true }),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return failedText(grokRequestFailedMessage);
  }
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => undefined);
    return failedText(rejectedGrokKeyJobMessage);
  }
  if (!response.ok) {
    const text = await errorText(response);
    return failedText(providerFailureMessage(text));
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    try {
      const payload: unknown = await response.json();
      const output = readText(payload);
      return output === null
        ? failedText(grokRequestFailedMessage)
        : { ok: true, output, modelId: grokTextModel, usage: readUsage(payload) };
    } catch {
      return failedText(grokRequestFailedMessage);
    }
  }
  if (!response.body) return failedText(grokRequestFailedMessage);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let state = emptyResponseStream();
  let reported: GrokStreamPhase | null = null;
  try {
    while (true) {
      const chunk = await reader.read();
      pending += decoder.decode(chunk.value, { stream: !chunk.done });
      const parsed = parseSseFrames(pending);
      pending = parsed.rest;
      for (const frame of parsed.frames) {
        state = noteResponseEvent(state, frame);
        reported = await reportPhase(state, reported, onPhase);
      }
      if (chunk.done) break;
    }
  } catch {
    return failedText(grokRequestFailedMessage);
  }
  if (pending.trim() !== "") {
    const flushed = parseSseFrames(`${pending}\n\n`);
    for (const frame of flushed.frames) {
      state = noteResponseEvent(state, frame);
      reported = await reportPhase(state, reported, onPhase);
    }
  }
  if (state.output === null) return failedText(grokRequestFailedMessage);
  return { ok: true, output: state.output, modelId: grokTextModel, usage: null };
}

export function grokImage(secret: string, prompt: string, fetchImpl: typeof fetch = fetch): Promise<GrokCall> {
  return postJson(
    secret,
    "/images/generations",
    grokImageModel,
    { model: grokImageModel, prompt, response_format: "b64_json" },
    readMedia,
    fetchImpl,
    90_000,
  );
}

export function grokVideo(
  secret: string,
  prompt: string,
  fetchImpl: typeof fetch = fetch,
  options?: { audio?: boolean },
): Promise<GrokCall> {
  const body: Record<string, unknown> = { model: grokVideoModel, prompt };
  if (options && typeof options.audio === "boolean") body.generate_audio = options.audio;
  return postJson(secret, "/videos/generations", grokVideoModel, body, readMedia, fetchImpl);
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

export function grokSpeech(secret: string, text: string, fetchImpl: typeof fetch = fetch): Promise<GrokCall> {
  return postSpeech(secret, text, fetchImpl);
}

async function postSpeech(secret: string, text: string, fetchImpl: typeof fetch): Promise<GrokCall> {
  let response: Response;
  try {
    response = await fetchImpl(`${XAI_API_BASE}/tts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text, language: "en" }),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    return { ok: false, modelId: grokSpeechModel, usage: null, output: null, message: grokRequestFailedMessage };
  }

  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => undefined);
    return { ok: false, modelId: grokSpeechModel, usage: null, output: null, message: rejectedGrokKeyJobMessage };
  }

  if (!response.ok) {
    const text = await errorText(response);
    return { ok: false, modelId: grokSpeechModel, usage: null, output: null, message: providerFailureMessage(text) };
  }

  const type = response.headers.get("content-type") ?? "";
  if (type.includes("json")) {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { ok: false, modelId: grokSpeechModel, usage: null, output: null, message: grokRequestFailedMessage };
    }
    return {
      ok: true,
      modelId: grokSpeechModel,
      usage: readUsage(payload),
      output: readMedia(payload),
    };
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    return { ok: false, modelId: grokSpeechModel, usage: null, output: null, message: grokRequestFailedMessage };
  }
  if (bytes.byteLength === 0) {
    return { ok: false, modelId: grokSpeechModel, usage: null, output: null, message: grokRequestFailedMessage };
  }
  return {
    ok: true,
    modelId: grokSpeechModel,
    usage: null,
    output: bytesToBase64(bytes),
  };
}
