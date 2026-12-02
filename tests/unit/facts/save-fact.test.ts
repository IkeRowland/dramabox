import { expect, test } from "vitest";
import { mapSaveFactRpcError, parseFactBody } from "../../../src/lib/facts/save-fact";

const valid = {
  kind: "motive" as const,
  subject: "Ada",
  statement: "Ada wants the key.",
  stillTrue: true,
};

test("a fact body parses, and a bad id or an unknown field does not", () => {
  expect(parseFactBody(valid)).toEqual(valid);
  expect(
    parseFactBody({
      id: "nope",
      kind: "motive",
      subject: "Ada",
      statement: "Ada wants the key.",
      stillTrue: true,
    }),
  ).toBeNull();
  expect(parseFactBody({ ...valid, extra: true })).toBeNull();
  expect(parseFactBody({ ...valid, script: "INT. ROOM" })).toBeNull();
  expect(parseFactBody({ subject: "Ada", statement: "Ada wants the key.", stillTrue: true })).toBeNull();
  expect(parseFactBody({ ...valid, stillTrue: "yes" })).toBeNull();
});

test("fact rpc failures map to the published sentences", () => {
  expect(mapSaveFactRpcError("invalid_fact")).toEqual({
    status: 400,
    code: "validation",
    message: "Check the fact and try again.",
  });
  expect(mapSaveFactRpcError("fact_not_found")).toEqual({
    status: 404,
    code: "forbidden",
    message: "That fact could not be found.",
  });
  expect(mapSaveFactRpcError("ERROR: script_locked\nCONTEXT: PL/pgSQL function")).toEqual({
    status: 409,
    code: "validation",
    message: "The script is locked.",
  });
  expect(mapSaveFactRpcError("nope")).toBeNull();
});
