import { expect, test } from "vitest";
import {
  mapProjectPromptPackError,
  parseProjectPromptPack,
} from "../../../src/lib/projects/prompt-pack";

const projectId = "11111111-1111-4111-8111-111111111111";
const packId = "22222222-2222-4222-8222-222222222222";

test("a pack id parses and an empty id clears", () => {
  expect(parseProjectPromptPack({ projectId, promptPackId: packId })).toEqual({
    projectId,
    promptPackId: packId,
  });
  expect(parseProjectPromptPack({ projectId, promptPackId: "" })).toEqual({
    projectId,
    promptPackId: null,
  });
});

test("an unknown field does not parse", () => {
  expect(
    parseProjectPromptPack({ projectId, promptPackId: packId, organizationId: projectId }),
  ).toBeNull();
});

test("the project codes map to the choice sentences", () => {
  expect(mapProjectPromptPackError("not_authenticated")).toBe("You need to sign in.");
  expect(mapProjectPromptPackError("forbidden")).toBe("You are not in an organization.");
  expect(mapProjectPromptPackError("project_not_found")).toBe("That project could not be found.");
  expect(mapProjectPromptPackError("prompt_pack_not_found")).toBe(
    "That prompt pack could not be found.",
  );
  expect(mapProjectPromptPackError("unknown_pack_code")).toBeNull();
});
