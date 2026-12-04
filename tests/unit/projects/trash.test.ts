import { expect, test } from "vitest";
import {
  daysUntilTrashDelete,
  selectAllIds,
  toggleSelected,
  trashDeleteLabel,
  trashRetentionDays,
} from "../../../src/lib/projects/trash";

const day = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-08-24T12:00:00.000Z");

test("trash keeps a project for 30 days", () => {
  expect(trashRetentionDays).toBe(30);
  const fresh = new Date(now).toISOString();
  expect(daysUntilTrashDelete(fresh, now)).toBe(30);
  expect(daysUntilTrashDelete(new Date(now - 29 * day).toISOString(), now)).toBe(1);
  expect(daysUntilTrashDelete(new Date(now - 30 * day).toISOString(), now)).toBe(0);
  expect(trashDeleteLabel(fresh)).toBe("Deletes on Sep 23");
});

test("select all toggles every visible id", () => {
  expect(selectAllIds(["a", "b"], new Set())).toEqual(new Set(["a", "b"]));
  expect(selectAllIds(["a", "b"], new Set(["a", "b"]))).toEqual(new Set());
  expect(toggleSelected(new Set(["a"]), "b", true)).toEqual(new Set(["a", "b"]));
  expect(toggleSelected(new Set(["a", "b"]), "a", false)).toEqual(new Set(["b"]));
});
