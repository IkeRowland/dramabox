# Components

### Studio UI

**Responsibility:** English desktop workbench. Renders server data. Polls the open episode's jobs.

**Key Interfaces:**

- Pages under `src/app/(studio)`
- Tasks drawer reading `jobs` for the episode

**Dependencies:** Supabase server client, TanStack Query for job lists

**Technology Stack:** React Server Components, Tailwind

### Gate service

**Responsibility:** Pure checks before a job row is inserted. Direction pairs, sheet approval, aspect ratio, spoken-line completeness, policy keyword block list, credit quote above the latest invoice.

**Key Interfaces:**

- `assertShotReady(shotId, stage)`
- `quote(modelId, stage)` returns `{ creditCharge, amountUsdEstimate, balanceKind }` or a refusal

**Dependencies:** Postgres reads, model catalog

**Technology Stack:** TypeScript in `src/lib/gates`. No I/O inside the pure direction function. Tests call it directly.

### Job service

**Responsibility:** Insert the job, write the pending debit, spawn Modal, and return. Enforce the concurrency cap in the same transaction as the insert.

**Key Interfaces:**

- `enqueue(input)` 
- `recover(jobId)` spawns ingest with the existing `muapi_request_id` and does not create a debit

**Dependencies:** Gate service, ledger, Modal SDK

**Technology Stack:** Server-only module. Uses `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET`

### Ledger

**Responsibility:** Append-only credits. Sandbox and live are separate sums. Paystack references are unique.

**Key Interfaces:**

- `available(organizationId, kind)`
- `hold(jobId, credits, kind)`
- `void(jobId)` when MuAPI did not bill
- `postPurchase(reference, credits)` idempotent

**Dependencies:** Postgres transaction

**Technology Stack:** SQL function `ledger_hold` so two confirms cannot overspend

### Modal workers

**Responsibility:** One function per stage. Submit functions POST to MuAPI and exit. Ingest GETs the result, copies bytes to Storage, and updates the job. Merge runs ffmpeg.

**Key Interfaces:**

- `submit_stage(job_id)`
- `ingest(job_id)`
- `merge(job_id)`

**Dependencies:** MuAPI key, Supabase service role

**Technology Stack:** Python 3.12 on Modal. Service role key exists only here and in the webhook route.

### Webhook receivers

**Responsibility:** Return fast. Verify the caller. Spawn ingest or write a purchase. Never trust a MuAPI output URL until ingest has GET it with the API key.

**Key Interfaces:**

- `POST /api/webhooks/muapi/{token}`
- `POST /api/webhooks/paystack`

**Dependencies:** Job service, ledger

**Technology Stack:** Next.js route handlers

### Component Diagrams

```mermaid
sequenceDiagram
    participant UI
    participant API as Next.js
    participant DB as Postgres
    participant M as Modal
    participant V as MuAPI
    UI->>API: Confirm full shot
    API->>API: Direction, sheet, quote, cap
    alt refused
        API-->>UI: 409 and no job
    else accepted
        API->>DB: Insert job and pending debit
        API->>M: spawn submit
        API-->>UI: 202 job id
        M->>V: POST model endpoint
        M->>DB: Store request id
        M-->>M: exit
        V->>API: Webhook
        API->>M: spawn ingest
        M->>V: GET result with API key
        M->>DB: Save cost and succeeded or recoverable
    end
```
