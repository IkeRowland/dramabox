import { expect, test } from "vitest";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";
import { buildChatBody } from "../../../src/lib/jobs/catalog";

const promptSchema = {
  required: ["prompt"],
  properties: {
    prompt: { type: "string" },
    model: { type: "string" },
  },
};

test("a rewrite prompt carries one sample and no voice id", () => {
  const prompt = rewritePrompt("Once upon a time.", [], null, null, null, [
    { name: "Bea", speechNote: "Formal questions.", speechSample: "Are you staying?" },
    { name: "Ada", speechNote: "", speechSample: "I said leave it." },
  ]);
  expect(prompt).toContain("Sample: I said leave it.");
  expect(prompt).toContain("Speech: Ada\nNote:\nSample: I said leave it.");
  expect(prompt).toContain("Speech: Bea\nNote: Formal questions.\nSample: Are you staying?");
  expect(prompt.indexOf("Speech: Ada")).toBeLessThan(prompt.indexOf("Speech: Bea"));

  const body = buildChatBody(promptSchema, prompt);
  expect(body).toEqual({ prompt });
  expect(body).not.toHaveProperty("voice_id");
  expect(body).not.toHaveProperty("voiceId");
  expect(body).not.toHaveProperty("audio");
  expect(JSON.stringify(body)).not.toContain("voice_id");
  expect(JSON.stringify(body)).not.toContain("voiceId");
  expect(JSON.stringify(body)).not.toContain('"audio"');
  expect(prompt).not.toContain("voice_id");
  expect(prompt).not.toContain("voice_ref");

  const quiet = rewritePrompt("Once upon a time.", [], null, null, null, [
    { name: "Ada", speechNote: "  ", speechSample: "" },
  ]);
  expect(quiet).toBe(rewritePrompt("Once upon a time.", []));
  expect(quiet).not.toContain("Speech:");
});
