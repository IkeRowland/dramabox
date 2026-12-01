import { expect, test } from "vitest";
import { available, type AvailableEntry } from "../../../src/lib/ledger/available";

const sandboxGrant: AvailableEntry = {
  kind: "grant",
  balanceKind: "sandbox",
  credits: 1000,
};

test("a sandbox grant of 1000 returns 1000 for sandbox and 0 for live", () => {
  expect(available([sandboxGrant], "sandbox")).toBe(1000);
  expect(available([sandboxGrant], "live")).toBe(0);
});

test("a live grant is ignored by the sandbox sum", () => {
  const liveGrant: AvailableEntry = {
    kind: "grant",
    balanceKind: "live",
    credits: 250,
  };
  expect(available([sandboxGrant, liveGrant], "sandbox")).toBe(1000);
  expect(available([liveGrant], "sandbox")).toBe(0);
});

test("a debit subtracts", () => {
  const debit: AvailableEntry = {
    kind: "debit",
    balanceKind: "sandbox",
    credits: 40,
  };
  expect(available([sandboxGrant, debit], "sandbox")).toBe(960);
});

test("a void adds the same amount back", () => {
  const debit: AvailableEntry = {
    kind: "debit",
    balanceKind: "sandbox",
    credits: 40,
  };
  const voidEntry: AvailableEntry = {
    kind: "void",
    balanceKind: "sandbox",
    credits: 40,
  };
  expect(available([sandboxGrant, debit, voidEntry], "sandbox")).toBe(1000);
});

test("a purchase adds", () => {
  const purchase: AvailableEntry = {
    kind: "purchase",
    balanceKind: "sandbox",
    credits: 100,
  };
  expect(available([sandboxGrant, purchase], "sandbox")).toBe(1100);
});

test("two debits both subtract", () => {
  const first: AvailableEntry = {
    kind: "debit",
    balanceKind: "sandbox",
    credits: 10,
  };
  const second: AvailableEntry = {
    kind: "debit",
    balanceKind: "sandbox",
    credits: 15,
  };
  expect(available([sandboxGrant, first, second], "sandbox")).toBe(975);
});

test("the function has no posted argument", () => {
  const pendingDebit: AvailableEntry = {
    kind: "debit",
    balanceKind: "sandbox",
    credits: 25,
  };
  expect(available([sandboxGrant, pendingDebit], "sandbox")).toBe(975);
  expect(available.length).toBe(2);
});
