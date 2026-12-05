import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  lockUnavailableName,
  mapLockRpcError,
  missingSceneHeadingMessage,
  parseLockBody,
  reversalRepeatMessage,
  scriptHasSceneHeading,
  unlockWarning,
} from "../../../src/lib/script/lock-script";

test("lock and unlock bodies are strict", () => {
  expect(parseLockBody({ action: "lock", confirmRepeat: false })).toEqual({
    action: "lock",
    confirmRepeat: false,
  });
  expect(parseLockBody({ action: "unlock", confirmClear: true })).toEqual({
    action: "unlock",
    confirmClear: true,
  });
  expect(parseLockBody({ action: "lock", confirmRepeat: false, confirmClear: true })).toBeNull();
  expect(parseLockBody({ action: "lock", confirmRepeat: false, extra: true })).toBeNull();
});

test("lock errors use the published sentences", () => {
  expect(mapLockRpcError("script_empty")).toEqual({
    status: 409,
    code: "validation",
    message: "Save a script before locking it.",
  });
  expect(mapLockRpcError("script_unlocked")).toEqual({
    status: 409,
    code: "script_unlocked",
    message: "The script is not locked.",
  });
  expect(mapLockRpcError("unlock_unconfirmed")).toEqual({
    status: 409,
    code: "validation",
    message: unlockWarning,
  });
  expect(unlockWarning).toBe("Unlocking clears image and shot approvals. The files stay.");
  expect(lockUnavailableName).toBe("Lock is unavailable until the script is saved.");
  expect(missingSceneHeadingMessage).toBe("Write a scene heading before locking.");
  expect(scriptHasSceneHeading("")).toBe(false);
  expect(scriptHasSceneHeading("INT. ROOM")).toBe(false);
  expect(scriptHasSceneHeading("## S01 | INT · Room | Dusk")).toBe(true);
  const route = readFileSync("src/app/api/episodes/[episodeId]/lock/route.ts", "utf8");
  expect(route).toContain("scriptHasSceneHeading");
  expect(route).toContain("missingSceneHeadingMessage");
  expect(route).not.toContain("target_seconds");
  expect(route).not.toContain("beats_accepted_at");
  expect(mapLockRpcError("reversal_repeat\nhidden identity")).toEqual({
    status: 409,
    code: "validation",
    message: reversalRepeatMessage("hidden identity"),
  });
  expect(mapLockRpcError("scene_number_used")).toEqual({
    status: 409,
    code: "validation",
    message: "That scene number is already used.",
  });
  expect(mapLockRpcError("reversal_repeat\n")).toBeNull();
  expect(mapLockRpcError("reversal_repeat\n   ")).toBeNull();
});
