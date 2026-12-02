import { expect, test } from "vitest";
import { repeatedReversal, reversalMechanisms } from "../../../src/lib/script/reversal";

const script = "INT. ROOM\nReversal: hidden identity\nReversal:\nreversal: other";

test("a reversal mechanism is the trimmed remainder of a Reversal line", () => {
  expect(reversalMechanisms(script)).toEqual(["hidden identity"]);
  expect(repeatedReversal(script, null)).toBeNull();
  expect(repeatedReversal(script, "INT. HALL\nReversal: hidden identity")).toBe("hidden identity");
  expect(repeatedReversal(script, "Reversal: Hidden identity")).toBeNull();
  expect(
    repeatedReversal(
      "Reversal: hidden identity\nReversal: last-second rescue",
      "Reversal: last-second rescue\nReversal: hidden identity",
    ),
  ).toBe("hidden identity");
});
