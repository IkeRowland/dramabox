# High Level Architecture

### Technical Summary

DramaBox is one Next.js application on Vercel. Server Components render the studio. Route handlers and server actions mutate Postgres through Supabase, using the signed-in user's row-level security context. Paid work is a row in `jobs` first and a Modal function second. The Modal function submits to MuAPI and returns. MuAPI calls a webhook, or a cron poller notices the job, and a second short Modal function copies the output into a private Storage bucket. Paystack webhooks add credit-ledger rows. Continuity checks, balance checks, and the concurrency cap run in the Next.js process before any video submit. That split is what keeps a bad reverse shot, a lost file, and a double webhook from becoming a second charge.

### Platform and Infrastructure Choice

**Platform:** Vercel + Supabase + Modal

**Key Services:** Vercel for the web app and cron, Supabase Postgres, Auth, and Storage, Modal for MuAPI submit, file ingest, and ffmpeg, MuAPI for models, Paystack for credit packs

**Deployment Host and Regions:** Create the Supabase project in the EU and leave it there. Vercel and Modal use EU-capable regions. The bucket, the database, and the webhook host stay in that project for the life of production data.

This is the stack the brief and the PRD already fixed. AWS would add accounts the product does not need. A second model vendor is out of scope.

### Repository Structure

**Structure:** Single repository, one application

**Monorepo Tool:** None

**Package Organization:** One Next.js app at the repository root, one `modal/` Python package, SQL migrations in `supabase/migrations`, shared types inside `src/lib/domain`. A workspace tool is not worth a second package manager for one deployable app.

### High Level Architecture Diagram

```mermaid
graph TD
    member[Member browser]
    vercel[Next.js on Vercel]
    db[(Supabase Postgres)]
    storage[Supabase Storage]
    modal[Modal workers]
    muapi[MuAPI]
    paystack[Paystack]

    member -->|HTTPS cookie session| vercel
    vercel -->|RLS queries| db
    vercel -->|signed URLs| storage
    vercel -->|spawn and return| modal
    modal -->|submit then exit| muapi
    muapi -->|webhook| vercel
    vercel -->|spawn ingest| modal
    modal -->|copy output| storage
    modal -->|mark job| db
    paystack -->|signed webhook| vercel
    vercel -->|ledger row| db
```

### Architectural Patterns

- **Modular monolith:** Product rules live in `src/lib`. Route handlers call those functions. _Rationale:_ Continuity, credits, and tenancy have to share one transaction boundary.
- **Job row as the state machine:** A generation is a `jobs` row. The UI renders that row. _Rationale:_ Refresh restores in-progress, failed, blocked, and recoverable work.
- **Submit then exit:** Modal does not poll a video render inside the function that submitted it. _Rationale:_ The PRD forbids holding a container while a provider renders.
- **Webhook as a wake-up, GET as the truth:** The MuAPI webhook starts ingest. Ingest reads `GET /predictions/{id}/result` with the server key before it stores a file or a cost. _Rationale:_ The webhook body is not authenticated by a documented signature, and it may omit `cost`.
- **Ledger, not a balance column:** Available credits are the sum of ledger rows. _Rationale:_ Paystack retries and recover-without-resubmit need an append-only history.
- **Prompt as a view:** The shot row holds direction, speaker, and references. The prompt string is built from that row. _Rationale:_ The next stage must not depend on text the user can accidentally desync.
- **Server-rendered studio:** Client components are limited to editors, the tasks drawer, and players. _Rationale:_ The workbench is data-heavy and permission-scoped.
