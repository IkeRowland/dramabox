export type GrokStreamPhase = "thinking" | "writing";

export type ResponseFrame = {
  event: string;
  data: string;
};

export type ResponseStreamState = {
  phase: GrokStreamPhase | null;
  output: string | null;
  deltas: string;
};

export function emptyResponseStream(): ResponseStreamState {
  return { phase: null, output: null, deltas: "" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOfResponse(response: Record<string, unknown>): string | null {
  if (typeof response.output_text === "string" && response.output_text.trim() !== "") {
    return response.output_text.trim();
  }
  if (!Array.isArray(response.output)) return null;
  const parts: string[] = [];
  for (const item of response.output) {
    if (!isRecord(item) || item.type === "reasoning") continue;
    if (typeof item.content === "string" && item.content.trim() !== "") parts.push(item.content);
    if (!Array.isArray(item.content)) continue;
    for (const block of item.content) {
      if (!isRecord(block) || typeof block.text !== "string") continue;
      parts.push(block.text);
    }
  }
  const text = parts.join("").trim();
  return text === "" ? null : text;
}

export function parseSseFrames(buffer: string): { frames: ResponseFrame[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const frames: ResponseFrame[] = [];
  let rest = normalized;
  while (true) {
    const split = rest.indexOf("\n\n");
    if (split < 0) break;
    const raw = rest.slice(0, split);
    rest = rest.slice(split + 2);
    const frame = frameFrom(raw);
    if (frame) frames.push(frame);
  }
  return { frames, rest };
}

function frameFrom(raw: string): ResponseFrame | null {
  let event = "";
  const data: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) event = line.slice("event:".length).trim();
    else if (line.startsWith("data:")) data.push(line.slice("data:".length).replace(/^ /, ""));
  }
  if (data.length === 0) return null;
  return { event, data: data.join("\n") };
}

export function noteResponseEvent(state: ResponseStreamState, frame: ResponseFrame): ResponseStreamState {
  let payload: unknown;
  try {
    payload = JSON.parse(frame.data);
  } catch {
    return state;
  }
  if (!isRecord(payload)) return state;
  const type = typeof payload.type === "string" ? payload.type : frame.event;
  if (type.startsWith("response.reasoning")) {
    if (state.phase === "writing") return state;
    return { ...state, phase: "thinking" };
  }
  if (type === "response.output_text.delta" && typeof payload.delta === "string") {
    return { ...state, phase: "writing", deltas: state.deltas + payload.delta };
  }
  if (type === "response.completed" && isRecord(payload.response)) {
    const completed = textOfResponse(payload.response);
    const deltas = state.deltas.trim();
    return { ...state, output: completed ?? (deltas === "" ? null : deltas) };
  }
  return state;
}

export function grokPhaseLabel(phase: GrokStreamPhase | null): string {
  if (phase === "writing") return "Grok is writing the script.";
  if (phase === "thinking") return "Grok is thinking.";
  return "Waiting for Grok.";
}

export function grokPhaseFromOutput(output: string | null): GrokStreamPhase | null {
  if (output === null || output.trim() === "") return null;
  let payload: unknown;
  try {
    payload = JSON.parse(output);
  } catch {
    return null;
  }
  if (!isRecord(payload)) return null;
  const phase = payload.kind === "grok-stream" ? payload.phase : payload.grok;
  return phase === "thinking" || phase === "writing" ? phase : null;
}
