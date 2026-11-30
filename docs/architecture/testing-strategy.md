# Testing Strategy

### Testing Pyramid

```text
        E2E
       /    \
 Integration
 /          \
Unit gates   Unit ledger
```

Most tests are unit tests of gates and ledger math. Integration tests hit a local Postgres. One Playwright path runs before live billing.

### Test Organization

#### Frontend Tests

```text
tests/unit/components/blocked-row.test.tsx
```

#### Backend Tests

```text
tests/unit/gates/direction.test.ts
tests/unit/ledger/available.test.ts
tests/integration/jobs/recover.test.ts
tests/integration/billing/paystack-replay.test.ts
```

#### E2E Tests

```text
tests/e2e/studio-path.spec.ts
```

That spec signs in, locks a script, loads a reverse pair that looks the same way, and asserts the video route returns `direction_blocked` with no job row.

### Test Examples

#### Frontend Component Test

```typescript
it("names the block and links to direction", () => {
  render(<BlockedRow reason="Both faces look screen-right" href="/shots/1" />);
  expect(screen.getByRole("status")).toHaveTextContent("screen-right");
  expect(screen.getByRole("link")).toHaveAttribute("href", "/shots/1");
});
```

#### Backend API Test

```typescript
it("recover does not create a second provider submit", async () => {
  const job = await seedRecoverableJob();
  const response = await postRecover(job.id);
  expect(response.status).toBe(202);
  expect(submitsFor(job.muapiRequestId)).toBe(1);
});
```

#### E2E Test

```typescript
test("a bad reverse spends nothing", async ({ page }) => {
  await signIn(page);
  await lockScript(page);
  await page.getByRole("button", { name: "Generate video" }).click();
  await expect(page.getByRole("status")).toContainText("look");
  expect(await videoJobCount()).toBe(0);
});
```
