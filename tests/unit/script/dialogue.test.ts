import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ScriptColumn } from "../../../src/components/script/ScriptColumn";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";
import {
  formatDialogueLine,
  parseDialogueLine,
} from "../../../src/lib/script/dialogue";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const dialogueRule =
  "A voice from outside the scene is Name (V.O.): line. A voice outside the frame is Name (O.S.): line. A voice on a call is Name (phone): line. A performance word may follow the mark. Thought stays an action.";

test("dialogue marks map onto delivery and the script column shows the mark", () => {
  expect(parseDialogueLine("Ada (V.O.): I left.")).toEqual({
    name: "Ada",
    delivery: "vo",
    performance: "",
    text: "I left.",
  });
  expect(parseDialogueLine("Bola (O.S., angry): Open it.")).toEqual({
    name: "Bola",
    delivery: "os",
    performance: "angry",
    text: "Open it.",
  });
  expect(parseDialogueLine("Chidi: Wait.")).toEqual({
    name: "Chidi",
    delivery: "on_camera",
    performance: "",
    text: "Wait.",
  });
  expect(parseDialogueLine("Ada (quiet):")).toEqual({
    name: "Ada",
    delivery: "on_camera",
    performance: "quiet",
    text: "",
  });
  expect(parseDialogueLine("Ada (V.O., quiet):")).toEqual({
    name: "Ada",
    delivery: "vo",
    performance: "quiet",
    text: "",
  });
  expect(parseDialogueLine("Ada (phone): Come home.")).toEqual({
    name: "Ada",
    delivery: "phone",
    performance: "",
    text: "Come home.",
  });
  expect(parseDialogueLine("Ada: (quiet) Ada wants the key.")).toEqual({
    name: "Ada",
    delivery: "on_camera",
    performance: "quiet",
    text: "Ada wants the key.",
  });
  expect(parseDialogueLine("Ada looks at the door.")).toBeNull();
  expect(parseDialogueLine("Ada thinks she should leave.")).toBeNull();

  const voiceOver = parseDialogueLine("Ada (V.O.): I left.");
  expect(voiceOver).not.toBeNull();
  if (!voiceOver) return;
  expect(formatDialogueLine(voiceOver)).toBe("Ada (V.O.): I left.");
  const offScreen = parseDialogueLine("Bola (O.S., angry): Open it.");
  expect(offScreen).not.toBeNull();
  if (!offScreen) return;
  expect(formatDialogueLine(offScreen)).toBe("Bola (O.S., angry): Open it.");

  const prompt = rewritePrompt("Once upon a time.", []);
  expect(prompt).toContain("Dialogue is CharacterName: (state) line.");
  expect(prompt).toContain(dialogueRule);
  expect(prompt).toContain("Turn inner thought into an action, an expression, or a narration line.");

  const html = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "Ada (V.O.): I left.\nBola (O.S., angry): Open it.\nChidi: Wait.",
      revision: "marks",
      episodeId: "episode-1",
      rewritePhase: "finished",
    }),
  );
  expect(html).toContain('data-delivery="vo"');
  expect(html).toContain("Ada (V.O.): I left.");
  expect(html).toContain('data-delivery="os"');
  expect(html).toContain("Bola (O.S., angry): Open it.");
  expect(html).toContain('data-delivery="on_camera"');
  expect(html).toContain("Chidi: Wait.");
});
