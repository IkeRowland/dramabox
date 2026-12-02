import { expect, test } from "vitest";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";

test("blocked stages name the missing prerequisite and the path back", () => {
  expect(stageBlocks.rewrite).toEqual({
    reason: "Raw content is empty. Rewrite stays closed until raw content exists.",
    linkLabel: "Back to raw content",
    path: "/raw",
  });
  expect(stageBlocks.assets).toEqual({
    reason: "The script is not locked. Extraction comes after a locked script.",
    linkLabel: "Back to AI rewrite",
    path: "/script",
  });
  expect(stageBlocks.video).toEqual({
    reason: "Video production stays closed until asset production is done.",
    linkLabel: "Back to asset production",
    path: "/assets",
  });
  expect(stageBlocks.merge).toEqual({
    reason: "Merge stays closed until video production is done.",
    linkLabel: "Back to video production",
    path: "/shots",
  });
  expect(stageBlocks.storyboard).toEqual({
    reason: "The script is not locked. Storyboard breakdown comes after a locked script.",
    linkLabel: "Back to AI rewrite",
    path: "/script",
  });
});
