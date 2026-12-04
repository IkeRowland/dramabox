import { expect, test } from "vitest";
import { mapSaveRawRpcError, parseSaveRawBody } from "../../../src/lib/script/save-raw";

test("a raw text body and a skip body parse, and mixed or extra keys do not", () => {
  expect(parseSaveRawBody({ rawText: "Mara counted the leaks." })).toEqual({
    ok: true,
    body: { rawText: "Mara counted the leaks." },
  });
  expect(parseSaveRawBody({ rawText: "" })).toEqual({
    ok: true,
    body: { rawText: "" },
  });
  expect(parseSaveRawBody({ skipRewrite: true })).toEqual({
    ok: true,
    body: { skipRewrite: true },
  });
  expect(parseSaveRawBody({ script: "INT. ROOM" })).toEqual({
    ok: true,
    body: { script: "INT. ROOM" },
  });
  expect(parseSaveRawBody({ script: "" })).toEqual({
    ok: true,
    body: { script: "" },
  });

  expect(parseSaveRawBody(undefined).ok).toBe(false);
  expect(parseSaveRawBody(null).ok).toBe(false);
  expect(parseSaveRawBody({}).ok).toBe(false);
  expect(parseSaveRawBody({ rawText: "Hello", skipRewrite: true }).ok).toBe(false);
  expect(parseSaveRawBody({ rawText: "Hello", extra: true }).ok).toBe(false);
  expect(parseSaveRawBody({ skipRewrite: true, note: "no" }).ok).toBe(false);
  expect(parseSaveRawBody({ skipRewrite: false }).ok).toBe(false);
  expect(parseSaveRawBody({ script: "INT. ROOM", rawText: "no" }).ok).toBe(false);
  expect(parseSaveRawBody({ script: "INT. ROOM", skipRewrite: true }).ok).toBe(false);
  expect(parseSaveRawBody({ script: 1 }).ok).toBe(false);
  expect(parseSaveRawBody(4).ok).toBe(false);
});

test("rpc failures map to the script route status, code, and message", () => {
  expect(mapSaveRawRpcError("not_authenticated")).toEqual({
    status: 401,
    code: "unauthenticated",
    message: "You need to sign in.",
  });
  expect(mapSaveRawRpcError("forbidden")).toEqual({
    status: 403,
    code: "forbidden",
    message: "You are not in an organization.",
  });
  expect(mapSaveRawRpcError("episode_not_found")).toEqual({
    status: 404,
    code: "forbidden",
    message: "That episode could not be found.",
  });
  expect(mapSaveRawRpcError("ERROR: script_locked\nCONTEXT: PL/pgSQL function")).toEqual({
    status: 409,
    code: "validation",
    message: "The script is locked.",
  });
  expect(mapSaveRawRpcError("scene_number_used")).toEqual({
    status: 409,
    code: "validation",
    message: "That scene number is already used.",
  });
  expect(mapSaveRawRpcError("raw_empty")).toEqual({
    status: 409,
    code: "validation",
    message: "Raw content has no text yet.",
  });
  expect(mapSaveRawRpcError("banned_word:cat")).toEqual({
    status: 409,
    code: "validation",
    message: "cat is banned. Rephrase it and save again.",
  });
  expect(mapSaveRawRpcError("banned_word:")).toBeNull();
  expect(mapSaveRawRpcError("invalid_resolution")).toBeNull();
});
