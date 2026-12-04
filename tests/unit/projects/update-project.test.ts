import { expect, test } from "vitest";
import {
  mapUpdateProjectError,
  parseProjectEdit,
  readProjectEdit,
} from "../../../src/lib/projects/update-project";

const projectId = "85a45f92-a285-4a76-a31f-b23ce0cc6a8d";
const styleId = "a2fae831-d5ab-455b-a9fb-c369ce9fe0b7";

test("a project edit keeps the name and visual style", () => {
  expect(
    parseProjectEdit({
      projectId,
      name: "  The night train  ",
      visualStyleId: styleId,
    }),
  ).toEqual({
    projectId,
    name: "The night train",
    visualStyleId: styleId,
  });
  expect(parseProjectEdit({ projectId, name: "   ", visualStyleId: styleId })).toBeNull();
  expect(parseProjectEdit({ projectId, name: "A".repeat(121), visualStyleId: styleId })).toBeNull();
});

test("project edit copy names the field that failed", () => {
  expect(readProjectEdit({ projectId, name: " ", visualStyleId: styleId })).toEqual({
    message: "Enter a project name.",
  });
  expect(readProjectEdit({ projectId, name: "A".repeat(121), visualStyleId: styleId })).toEqual({
    message: "Use a project name of 120 characters or fewer.",
  });
  expect(mapUpdateProjectError("ERROR: project_in_trash")).toBe(
    "Restore this project before editing it.",
  );
  expect(mapUpdateProjectError("style_not_ready")).toBe("That visual style is not ready.");
});
