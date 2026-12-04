import { expect, test } from "vitest";
import {
  lockUnavailableName,
  mapLockRpcError,
  parseLockBody,
  reversalRepeatMessage,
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
