import { expect, test } from "vitest";
import { grokTextStream } from "../../../src/lib/grok/client";
import {
  emptyResponseStream,
  grokPhaseFromOutput,
  grokPhaseLabel,
  noteResponseEvent,
  parseSseFrames,
} from "../../../src/lib/grok/response-stream";

const script = "## S01 | INT · Room | Dusk\nShe waits.\n";

const transcript = [
  `event: response.reasoning_summary_text.delta`,
  `data: ${JSON.stringify({ type: "response.reasoning_summary_text.delta", delta: "Considering the scene." })}`,
  ``,
  `event: response.output_text.delta`,
  `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "## S01" })}`,
  ``,
  `event: response.completed`,
  `data: ${JSON.stringify({
    type: "response.completed",
    response: {
      output_text: script,
      output: [
        { type: "reasoning", content: [{ type: "summary_text", text: "secret reasoning" }] },
        { type: "message", content: [{ type: "output_text", text: script }] },
      ],
    },
  })}`,
  ``,
  ``,
].join("\n");

test("a Responses stream moves from thinking to writing and finishes on response.completed", () => {
  const { frames, rest } = parseSseFrames(transcript);
  expect(rest).toBe("");
  let state = emptyResponseStream();
  const phases: string[] = [];
  for (const frame of frames) {
    state = noteResponseEvent(state, frame);
    if (state.phase && phases.at(-1) !== state.phase) phases.push(state.phase);
  }
  expect(phases).toEqual(["thinking", "writing"]);
  expect(state.output).toBe(script.trim());
  expect(state.output).not.toContain("secret reasoning");
  expect(grokPhaseLabel("thinking")).toBe("Grok is thinking.");
  expect(grokPhaseLabel("writing")).toBe("Grok is writing the script.");
  expect(grokPhaseLabel(null)).toBe("Waiting for Grok.");
});

test("a stored job phase is read from the stream marker and the project script job", () => {
  expect(grokPhaseFromOutput(JSON.stringify({ kind: "grok-stream", phase: "thinking" }))).toBe("thinking");
  expect(grokPhaseFromOutput(JSON.stringify({ kind: "project-scripts", grok: "writing" }))).toBe("writing");
  expect(grokPhaseFromOutput(script)).toBeNull();
});

test("grokTextStream reports phases and returns the completed script", async () => {
  const phases: string[] = [];
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(transcript));
      controller.close();
    },
  });
  const result = await grokTextStream(
    "secret",
    "Write.",
    async () =>
      new Response(body, {
        headers: { "content-type": "text/event-stream" },
      }),
    1_000,
    async (phase) => {
      phases.push(phase);
    },
  );
  expect(phases).toEqual(["thinking", "writing"]);
  expect(result).toMatchObject({ ok: true, output: script.trim() });
});

test("a stream that never completes is a failed Grok request", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode(
          `event: response.reasoning_summary_text.delta\ndata: ${JSON.stringify({
            type: "response.reasoning_summary_text.delta",
            delta: "Still thinking.",
          })}\n\n`,
        ),
      );
      controller.close();
    },
  });
  const result = await grokTextStream(
    "secret",
    "Write.",
    async () => new Response(body, { headers: { "content-type": "text/event-stream" } }),
    1_000,
    async () => undefined,
  );
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.message).toBe("The Grok request failed.");
});
