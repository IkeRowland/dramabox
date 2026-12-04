import { expect, test } from "vitest";
import {
  appearanceWithDecision,
  missingCharacterFields,
  openFactsMessage,
  siteMaterialsMissing,
} from "../../../src/lib/assets/blanks";

test("a stated appearance has no blanks, and a silent hair field stays open", () => {
  expect(missingCharacterFields("A young woman with black hair and a lean build.")).toEqual([]);
  expect(missingCharacterFields("A young woman of lean build.")).toEqual(["hair"]);
  expect(missingCharacterFields("A calm face.")).toEqual(["age impression", "hair", "build"]);
  expect(siteMaterialsMissing("")).toBe(true);
  expect(siteMaterialsMissing("teak panels")).toBe(false);
  expect(appearanceWithDecision("A young woman of lean build.", "short black hair")).toBe(
    "A young woman of lean build.\nshort black hair",
  );
  expect(appearanceWithDecision("A young woman of lean build.\nshort black hair", "short black hair")).toBe(
    "A young woman of lean build.\nshort black hair",
  );
  expect(openFactsMessage(["hair"])).toBe("Decide the open facts first. hair");
});
