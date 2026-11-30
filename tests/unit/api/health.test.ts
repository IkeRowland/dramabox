import { expect, test } from "vitest";
import { GET } from "../../../src/app/api/health/route";

test("GET /api/health returns 200", async () => {
  const response = await GET();
  expect(response.status).toBe(200);
});
