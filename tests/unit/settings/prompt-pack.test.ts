import { expect, test } from "vitest";
import { mapPromptPackError, normalizePromptPack } from "../../../src/lib/settings/prompt-pack";

test("a trimmed name and body are kept and surrounding spaces are removed", () => {
  expect(normalizePromptPack("  House  ", "  Write in short lines.  ")).toEqual({
    ok: true,
    name: "House",
    body: "Write in short lines.",
  });
});

test("a blank name or body returns its code", () => {
  expect(normalizePromptPack("   ", "Write in short lines.")).toEqual({
    ok: false,
    code: "blank_prompt_pack",
  });
  expect(normalizePromptPack("House", "   ")).toEqual({
    ok: false,
    code: "blank_prompt_pack_body",
  });
});

test("the settings codes map to the pack sentences", () => {
  expect(mapPromptPackError("blank_prompt_pack")).toBe("Enter a pack name.");
  expect(mapPromptPackError("blank_prompt_pack_body")).toBe("Enter the pack text.");
  expect(mapPromptPackError("duplicate_prompt_pack")).toBe("That pack name is already used.");
  expect(mapPromptPackError("not_owner")).toBe("You are not the owner.");
  expect(mapPromptPackError("forbidden")).toBe("You are not the owner.");
  expect(mapPromptPackError("not_authenticated")).toBe("You need to sign in.");
  expect(mapPromptPackError("unknown_pack_code")).toBeNull();
});
