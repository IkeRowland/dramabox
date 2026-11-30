# API Specification

### REST API Specification

The browser calls only these routes. All routes except auth callbacks, the health route, and the two webhooks require a Supabase session. Identifiers in the path are checked against the session organization inside the handler and again by RLS.

```yaml
openapi: 3.0.3
info:
  title: DramaBox API
  version: 0.1.0
  description: Product API. Provider keys never appear in schemas.
servers:
  - url: https://app.dramabox.local
paths:
  /api/health:
    get:
      summary: Liveness, no vendor calls
  /api/projects:
    post:
      summary: Create a project with an immutable aspect ratio
  /api/episodes/{episodeId}/script:
    put:
      summary: Autosave raw text or script and apply banned words
  /api/episodes/{episodeId}/rewrite:
    post:
      summary: Create a rewrite job when the balance covers the quote
  /api/episodes/{episodeId}/lock:
    post:
      summary: Lock the script, or unlock and clear downstream approvals
  /api/episodes/{episodeId}/facts:
    get:
      summary: Read the fact ledger
    put:
      summary: Edit a fact, including still-true
  /api/projects/{projectId}/extract:
    post:
      summary: Extract characters, scenes, and props from the locked script
  /api/assets/{assetId}/generate:
    post:
      summary: Generate a sheet or still after confirm
  /api/episodes/{episodeId}/storyboard:
    post:
      summary: Break the locked script into shots
  /api/shots/{shotId}/direction:
    put:
      summary: Edit camera side, screen direction, and look target
  /api/shots/{shotId}/still:
    post:
      summary: Queue a still only when the shot is not blocked
  /api/shots/{shotId}/motion:
    post:
      summary: Queue a short draft motion test from an approved still
  /api/shots/{shotId}/video:
    post:
      summary: Queue the full shot after an accepted motion test
  /api/shots/{shotId}/takes/{takeId}/fail:
    post:
      summary: Fail a take for hand, merge, wardrobe, or mouth. Keep the still
  /api/jobs/{jobId}/recover:
    post:
      summary: Copy an existing provider file. Does not submit again
  /api/lines/{lineId}/stem:
    post:
      summary: One speaker stem
  /api/lines/{lineId}/lipsync:
    post:
      summary: Lip-sync one confirmed face box
  /api/episodes/{episodeId}/merge:
    post:
      summary: ffmpeg merge of passed shots
  /api/billing/checkout:
    post:
      summary: Owner starts a Paystack checkout for one pack
  /api/webhooks/muapi/{token}:
    post:
      summary: Wake ingest. Token is a server secret
  /api/webhooks/paystack:
    post:
      summary: Verify HMAC and credit the ledger once
  /api/internal/poll-jobs:
    post:
      summary: Cron. Header x-cron-secret. Spawns ingest for stale running jobs
```

Error body for every 4xx and 5xx:

```typescript
interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    timestamp: string;
    requestId: string;
  };
}
```

Codes the client must handle: `unauthenticated`, `forbidden`, `balance_insufficient`, `concurrency_cap`, `script_unlocked`, `direction_blocked`, `below_cost`, `policy_blocked`, `spoken_line_incomplete`, `recoverable`, `validation`.
