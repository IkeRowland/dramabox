# DramaBox Fullstack Architecture Document

## Introduction

This document is the architecture for DramaBox, a paid multi-tenant short-drama studio. It covers the browser app, the product API, worker jobs, data, and the external vendors. Implementation follows this document together with `docs/prd.md` and `docs/studio-experience.md`.

The product shape is a modular monolith plus short-lived workers. The Next.js app owns every customer request, every permission check, and every credit decision. Postgres holds the shot, the fact ledger, and the job. Modal starts a generation and then exits. MuAPI renders. A later ingest step copies the finished file into Supabase Storage. The browser never holds a provider key and never waits on a render.

### Starter Template or Existing Project

Greenfield. Scaffold with the official `create-next-app` TypeScript and Tailwind options. Do not use T3, Turborepo, or any Huobao Drama file as the starter. `docs/reference/huobao-drama/` is a reference clone and is not a package dependency.

### Change Log

| Date | Version | Description | Author |
| --- | --- | --- | --- |
| 2026-11-30 | 0.1 | Fullstack architecture from the PRD. Versions pinned from the npm registry on this date. | Architect |
| 2026-11-30 | 0.2 | Added the reference production fields the research gates depend on: episode bindings, shot grammar, sound cues, covers, and reversible asset delete. | Architect |

## High Level Architecture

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

## Tech Stack

Versions below are the npm registry versions on 2026-11-30. The lockfile created at scaffold is the pin. Do not upgrade a major during a feature story.

### Technology Stack Table

| Category | Technology | Version | Purpose | Rationale |
| --- | --- | --- | --- | --- |
| Frontend Language | TypeScript | 7.0.2 | App and domain types | Required by the PRD |
| Frontend Framework | Next.js | 16.4.6 | UI and product API | App Router on Vercel |
| UI Component Library | None | — | Studio components in `src/components` | Original UI. No purchased kit and no Huobao components |
| State Management | React plus TanStack Query | React 19.3.1, Query 5.108.4 | Server data and job polling | Editors use local state. Jobs are server state |
| Backend Language | TypeScript and Python | TS 7.0.2, Python 3.12 on Modal | Product API and workers | Node stays off the render path. ffmpeg and MuAPI I/O run in Python |
| Backend Framework | Next.js route handlers | 16.4.6 | Product API | One deployable with the UI |
| API Style | REST JSON | — | Browser to DramaBox | Simple to test. No GraphQL |
| Database | Supabase Postgres | Supabase-managed 15 | System of record | RLS is the tenant boundary |
| Cache | None | — | — | Job status is a row. Add a cache only after a measured hot path |
| File Storage | Supabase Storage | — | Stills, sheets, stems, films | Private bucket, org-prefixed paths |
| Authentication | Supabase Auth with `@supabase/ssr` | supabase-js 2.120.0, ssr 0.12.7 | Cookie session | Members never see provider keys |
| Frontend Testing | Vitest and Testing Library | Vitest 5.1.2, Testing Library 16.3.3 | Components and pure gates | Direction and credit rules are pure functions |
| Backend Testing | Vitest | 5.1.2 | Route and ledger tests | Same runner. MuAPI and Paystack are fakes |
| E2E Testing | Playwright | 1.65.1 | Critical studio path | Required before live Paystack |
| Build Tool | Next.js | 16.4.6 | `next build` | Vercel default |
| Bundler | Turbopack | bundled with Next 16 | Dev and build | Do not add Webpack config |
| IaC Tool | SQL migrations | Supabase CLI | Schema | Modal app code is the worker definition. No Terraform |
| CI/CD | GitHub Actions and Vercel | — | Test and deploy | Vercel deploys the app. Actions run tests |
| Monitoring | Vercel logs and job queries | — | Failures, rejects, margin | No extra vendor until an alert is required |
| Logging | Structured JSON | — | Request id on every error | One shape for routes and workers |
| CSS Framework | Tailwind CSS | 4.3.5 | Studio styling | Required by the PRD |
| Worker SDK | `modal` JavaScript SDK | 0.11.2 | Spawn from Node 22 | Server-only. Python SDK is pinned in `modal/requirements.txt` at scaffold |
| Validation | Zod | 4.6.7 | Input and webhook bodies | Reject unknown fields on writes |
| Payments | Paystack | — | Credit packs | Only payment vendor |
| Models | MuAPI | — | Text, image, video, voice, lip-sync | Only model vendor |

## Data Models

Every production row carries `organization_id`. Types below are the shared contract. SQL in the database section is the physical shape.

### Organization and membership

**Purpose:** Tenant and the two roles, owner and member.

**Key Attributes:**

- `id`: uuid
- `name`: string
- `concurrency_cap`: integer — running paid jobs allowed at once
- `role`: `owner` or `member`

#### TypeScript Interface

```typescript
export type MemberRole = "owner" | "member";

export interface Organization {
  id: string;
  name: string;
  concurrencyCap: number;
}

export interface Membership {
  organizationId: string;
  userId: string;
  role: MemberRole;
}
```

#### Relationships

- An organization has many members, projects, prompt packs, ledger rows, and jobs.
- A user has one membership in this release. The schema still allows a later second organization without a rewrite.

### Project, season, and episode

**Purpose:** A series container, an ordered season with an ending, and the episode being produced.

**Key Attributes:**

- `aspect_ratio`: `16:9` or `9:16`, immutable after insert
- `boundary`: text on the season, the declared ending
- `script_locked_at`: timestamp or null

#### TypeScript Interface

```typescript
export type AspectRatio = "16:9" | "9:16";

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  genre: string | null;
  logline: string | null;
  coverPath: string | null;
  aspectRatio: AspectRatio;
  visualStyleId: string;
  promptPackId: string | null;
}

export interface Season {
  id: string;
  projectId: string;
  position: number;
  boundary: string;
}

export interface Episode {
  id: string;
  seasonId: string;
  position: number;
  title: string;
  resolution: string;
  rawText: string;
  script: string;
  scriptLockedAt: string | null;
  status: "draft" | "locked" | "done";
}
```

#### Relationships

- A project has many seasons. A season has many episodes.
- Unlocking a script clears downstream approvals. It does not delete files.

### Fact

**Purpose:** The memory the rewriter must not contradict.

**Key Attributes:**

- `kind`: `motive`, `wardrobe`, `prop`, or `event`
- `still_true`: boolean
- `source_episode_id`: where the fact entered the season

#### TypeScript Interface

```typescript
export type FactKind = "motive" | "wardrobe" | "prop" | "event";

export interface Fact {
  id: string;
  episodeId: string;
  kind: FactKind;
  subject: string;
  statement: string;
  stillTrue: boolean;
  sourceEpisodeId: string;
}
```

#### Relationships

- Creating the next episode copies rows where `still_true` is true.
- A fact belongs to a subject name that matches a project asset when one exists.

### Asset, sheet, and favorite

**Purpose:** Project-level cast, places, and props. A character is not ready without an approved multi-angle sheet.

**Key Attributes:**

- `kind`: `character`, `scene`, or `prop`
- `facts`: jsonb matching the studio fields for that kind
- `sheet_approved_at`: null until a front view and one other angle are approved

#### TypeScript Interface

```typescript
export type AssetKind = "character" | "scene" | "prop";

export interface Asset {
  id: string;
  projectId: string;
  kind: AssetKind;
  name: string;
  facts: Record<string, string>;
  prompt: string;
  promptStale: boolean;
  sheetApprovedAt: string | null;
}

export interface AssetFile {
  id: string;
  assetId: string;
  role: "front" | "angle" | "still" | "voice_sample";
  storagePath: string;
  approved: boolean;
}
```

#### Relationships

- Assets belong to the project, not the episode. Episodes bind them.
- A favorite points at an asset or a prompt pack. Copying a favorite into another project duplicates the row and the files.

### Shot and line

**Purpose:** The direction record and the spoken line. This row is the source of truth. The prompt is derived.

**Key Attributes:**

- `camera_side`: which side of the axis the camera is on
- `status`: `draft`, `blocked`, `ready`, `still_approved`, `motion_accepted`, `picture_ready`
- `prompt_override`: cleared when direction or facts change
- `face_box`: normalized box, confirmed by the member before lip-sync

#### TypeScript Interface

```typescript
export interface Shot {
  id: string;
  episodeId: string;
  number: number;
  description: string;
  atmosphere: string;
  shotType: string;
  cameraAngle: string;
  cameraMovement: string;
  durationMs: number;
  cameraSide: "a" | "b";
  soundCue: string | null;
  status: "draft" | "blocked" | "ready" | "still_approved" | "motion_accepted" | "picture_ready";
  blockReason: string | null;
  directionOverride: boolean;
  promptOverride: string | null;
}

export interface ShotPerformer {
  shotId: string;
  assetId: string;
  screenDirection: "left" | "right" | "camera";
  lookTarget: string;
}

export interface SpokenLine {
  id: string;
  shotId: string;
  speakerAssetId: string;
  text: string;
  pace: string;
  emotion: string;
  faceBox: { x: number; y: number; w: number; h: number } | null;
  stemPath: string | null;
  lipsyncAccepted: boolean;
}
```

#### Relationships

- A shot has performers, references, takes, and spoken lines. `soundCue` is stored for the merge and is excluded from the video request.
- An episode binds assets through `episode_assets`. The project library is the source. The binding is the subset this episode uses.
- Adjacent reverse shots are a pair when they share the same two performers and opposite intended directions.

### Job, take, and ledger

**Purpose:** One row per attempt, one append-only credit history, one main take per slot.

**Key Attributes:**

- `stage`: `rewrite`, `extract`, `sheet`, `still`, `motion`, `video`, `voice`, `lipsync`, `ingest`, `merge`
- `status`: `queued`, `running`, `succeeded`, `failed`, `blocked`, `recoverable`
- `amount_usd`: from MuAPI after the authenticated GET
- `credit_charge`: DramaBox price, always greater than `amount_usd` on a live debit
- `balance_kind`: `sandbox` or `live`

#### TypeScript Interface

```typescript
export type JobStage =
  | "rewrite" | "extract" | "sheet" | "still" | "motion"
  | "video" | "voice" | "lipsync" | "ingest" | "merge";

export type JobStatus =
  | "queued" | "running" | "succeeded" | "failed" | "blocked" | "recoverable";

export interface Job {
  id: string;
  organizationId: string;
  episodeId: string | null;
  shotId: string | null;
  stage: JobStage;
  status: JobStatus;
  muapiRequestId: string | null;
  amountUsd: number | null;
  creditCharge: number;
  balanceKind: "sandbox" | "live";
  outputPath: string | null;
  failureCode: string | null;
  failureReason: string | null;
  providerBilled: boolean;
}

export interface LedgerEntry {
  id: string;
  organizationId: string;
  kind: "grant" | "purchase" | "debit" | "void";
  balanceKind: "sandbox" | "live";
  credits: number;
  jobId: string | null;
  paystackReference: string | null;
  posted: boolean;
}
```

#### Relationships

- A take points at a job and a shot. Exactly one take per slot is `is_main`.
- A debit references a job. A purchase references a unique Paystack reference.
- Available credits of a kind are `sum(grant, purchase) - sum(posted or pending debit) + sum(void)` for that kind.

## API Specification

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

## Components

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

## External APIs

### MuAPI API

- **Purpose:** Text, image, video, voice, and lip-sync
- **Documentation:** https://muapi.ai/docs/api-reference and https://muapi.ai/docs/webhooks
- **Base URL(s):** `https://api.muapi.ai/api/v1`
- **Authentication:** Header `x-api-key`. Server and Modal only
- **Rate Limits:** Not published. The organization concurrency cap is the product limit. Back off on HTTP 429 and leave the job `running` for the poller

**Key Endpoints Used:**

- `POST /api/v1/{model_endpoint}?webhook={url}` — submit a stage
- `GET /api/v1/predictions/{request_id}/result` — status, outputs, and `cost.amount_usd`
- `POST /api/v1/upload_file` — upload a still or reference before a model that needs a URL
- `GET /api/v1/key/info` — confirm the key is sandbox or production at startup
- `GET /api/v1/account/balance` — operator check, not customer billing

**Integration Notes:** Model endpoint paths and bodies come from the catalog at runtime, stored in `model_catalog.endpoint` and `model_catalog.input_template`. Do not hardcode a model id in a story. The webhook query value is `https://{app}/api/webhooks/muapi/{MUAPI_WEBHOOK_TOKEN}`. Ingest always re-fetches the result so cost and outputs are read with the API key. Sandbox keys (`is_test: true`) debit the sandbox ledger only. A production key must not run while the organization is on sandbox credits.

### Paystack API

- **Purpose:** Sell credit packs
- **Documentation:** https://paystack.com/docs/payments/webhooks/
- **Base URL(s):** `https://api.paystack.co`
- **Authentication:** `Authorization: Bearer PAYSTACK_SECRET_KEY` from the server. Webhook HMAC SHA512 of the raw body in `x-paystack-signature`
- **Rate Limits:** Checkout is owner-driven. One pending checkout per organization

**Key Endpoints Used:**

- `POST /transaction/initialize` — start checkout for a pack
- Webhook `charge.success` — credit the ledger once

**Integration Notes:** Store `paystack_reference` unique on the ledger. Verify the signature before any insert. Confirm the amount matches the pack. Ignore events whose reference is already posted.

### Modal API

- **Purpose:** Spawn workers from Next.js
- **Documentation:** https://modal.com/docs/guide/functions
- **Base URL(s):** Modal control plane via the JavaScript SDK
- **Authentication:** `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET`, server only
- **Rate Limits:** Spawn is short. Do not call `.remote()` in a way that waits for a video render

**Key Endpoints Used:**

- Spawn `submit_stage`, `ingest`, and `merge` by function name

**Integration Notes:** Node 22 or newer on the Vercel runtime that imports `modal`. The Python image includes ffmpeg. Functions write to Postgres with the service role and touch only the `job_id` they were given.

## Core Workflows

```mermaid
sequenceDiagram
    participant UI
    participant API as Next.js
    participant DB as Postgres
    UI->>API: Save direction on shot B
    API->>DB: Load shot A and shot B performers
    alt both look the same way and no third look target
        API->>DB: status blocked, reason stored
        API-->>UI: Blocked row, no video route
    else directions oppose or override stored
        API->>DB: status ready
        API-->>UI: Still action enabled
    end
```

```mermaid
sequenceDiagram
    participant Owner
    participant API as Next.js
    participant PS as Paystack
    participant DB as Postgres
    Owner->>API: Buy pack
    API->>PS: Initialize transaction
    PS-->>Owner: Checkout
    PS->>API: charge.success
    API->>API: Verify HMAC and amount
    API->>DB: Insert purchase if reference is new
    API-->>PS: 200
    PS->>API: Retry the same event
    API->>DB: Reference exists
    API-->>PS: 200 and no second insert
```

Recover path: if MuAPI status is `completed` and Storage has no object, the job becomes `recoverable` and the pending debit stays. `POST /recover` spawns ingest only. A new submit exists on a different route and creates a new job and a new debit after confirm.

Policy path: a refused prompt inserts no video job. If MuAPI later fails a job it already accepted, store the reason. Void the debit only when `cost.refunded` is true or the result says the task was not billed.

## Database Schema

```sql
create extension if not exists pgcrypto;

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  concurrency_cap integer not null default 2 check (concurrency_cap > 0),
  created_at timestamptz not null default now()
);

create table memberships (
  organization_id uuid not null references organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null check (role in ('owner', 'member')),
  primary key (organization_id, user_id)
);

create table visual_styles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  prompt_fragment text not null
);

create table prompt_packs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  body text not null
);

create table banned_words (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  word text not null,
  replacement text
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name text not null,
  genre text,
  logline text,
  cover_path text,
  aspect_ratio text not null check (aspect_ratio in ('16:9', '9:16')),
  visual_style_id uuid not null references visual_styles(id),
  prompt_pack_id uuid references prompt_packs(id),
  created_at timestamptz not null default now()
);

create table seasons (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  organization_id uuid not null references organizations(id),
  position integer not null,
  boundary text not null default '',
  unique (project_id, position)
);

create table episodes (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id),
  organization_id uuid not null references organizations(id),
  position integer not null,
  title text not null,
  resolution text not null default '720p',
  raw_text text not null default '',
  script text not null default '',
  script_locked_at timestamptz,
  status text not null default 'draft' check (status in ('draft', 'locked', 'done')),
  unique (season_id, position)
);

create table facts (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id),
  organization_id uuid not null references organizations(id),
  kind text not null check (kind in ('motive', 'wardrobe', 'prop', 'event')),
  subject text not null,
  statement text not null,
  still_true boolean not null default true,
  source_episode_id uuid not null references episodes(id)
);

create table assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id),
  organization_id uuid not null references organizations(id),
  kind text not null check (kind in ('character', 'scene', 'prop')),
  name text not null,
  facts jsonb not null default '{}',
  prompt text not null default '',
  prompt_stale boolean not null default false,
  sheet_approved_at timestamptz,
  voice_ref text,
  deleted_at timestamptz
);

create unique index assets_active_name
  on assets (project_id, kind, name)
  where deleted_at is null;

create table episode_assets (
  episode_id uuid not null references episodes(id) on delete cascade,
  asset_id uuid not null references assets(id),
  organization_id uuid not null references organizations(id),
  primary key (episode_id, asset_id)
);

create table asset_files (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  organization_id uuid not null references organizations(id),
  role text not null check (role in ('front', 'angle', 'still', 'voice_sample')),
  storage_path text not null,
  approved boolean not null default false
);

create table favorites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  asset_id uuid references assets(id),
  prompt_pack_id uuid references prompt_packs(id),
  check (num_nonnulls(asset_id, prompt_pack_id) = 1)
);

create table shots (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id),
  organization_id uuid not null references organizations(id),
  number integer not null,
  description text not null default '',
  atmosphere text not null default '',
  shot_type text not null default '',
  camera_angle text not null default '',
  camera_movement text not null default '',
  sound_cue text,
  duration_ms integer not null check (duration_ms > 0),
  camera_side text not null default 'a' check (camera_side in ('a', 'b')),
  status text not null default 'draft',
  block_reason text,
  direction_override boolean not null default false,
  prompt_override text,
  unique (episode_id, number)
);

create table shot_performers (
  shot_id uuid not null references shots(id) on delete cascade,
  asset_id uuid not null references assets(id),
  organization_id uuid not null references organizations(id),
  screen_direction text not null check (screen_direction in ('left', 'right', 'camera')),
  look_target text not null,
  primary key (shot_id, asset_id)
);

create table shot_refs (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references shots(id) on delete cascade,
  organization_id uuid not null references organizations(id),
  asset_id uuid references assets(id),
  kind text not null check (kind in ('image', 'video', 'audio', 'first', 'last')),
  storage_path text,
  blocked_reason text
);

create table spoken_lines (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references shots(id) on delete cascade,
  organization_id uuid not null references organizations(id),
  speaker_asset_id uuid not null references assets(id),
  text text not null,
  pace text not null default 'natural',
  emotion text not null default 'neutral',
  face_box jsonb,
  stem_path text,
  lipsync_accepted boolean not null default false
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  episode_id uuid references episodes(id),
  shot_id uuid references shots(id),
  stage text not null,
  status text not null,
  muapi_request_id text,
  muapi_endpoint text,
  amount_usd numeric(12, 6),
  credit_charge numeric(12, 4) not null default 0,
  balance_kind text not null check (balance_kind in ('sandbox', 'live')),
  output_path text,
  failure_code text,
  failure_reason text,
  provider_billed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index jobs_one_open_request
  on jobs (muapi_request_id)
  where muapi_request_id is not null;

create table takes (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references shots(id) on delete cascade,
  job_id uuid not null references jobs(id),
  organization_id uuid not null references organizations(id),
  slot text not null check (slot in ('still', 'motion', 'picture', 'lipsync')),
  is_main boolean not null default false,
  fail_reason text
);

create unique index takes_one_main
  on takes (shot_id, slot)
  where is_main;

create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  kind text not null check (kind in ('grant', 'purchase', 'debit', 'void')),
  balance_kind text not null check (balance_kind in ('sandbox', 'live')),
  credits numeric(12, 4) not null check (credits > 0),
  job_id uuid references jobs(id),
  paystack_reference text,
  posted boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index ledger_paystack_once
  on ledger_entries (paystack_reference)
  where paystack_reference is not null;

create table model_catalog (
  id text primary key,
  modality text not null check (modality in ('chat', 'image', 'video', 'voice', 'lipsync')),
  tier text not null check (tier in ('draft', 'final')),
  endpoint text not null,
  latest_amount_usd numeric(12, 6),
  credit_price numeric(12, 4),
  live_enabled boolean not null default false
);

create table credit_packs (
  id text primary key,
  paystack_amount_subunit integer not null,
  currency text not null,
  credits numeric(12, 4) not null
);

create table merges (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id),
  organization_id uuid not null references organizations(id),
  job_id uuid references jobs(id),
  storage_path text,
  status text not null
);

alter table organizations enable row level security;
-- Repeat ENABLE ROW LEVEL SECURITY on every table above.
-- Policy shape: organization_id in (select organization_id from memberships where user_id = auth.uid())
```

Storage bucket `productions` is private. Object key: `{organization_id}/{project_id}/{episode_id}/{job_id}/{filename}`. Storage policies use the same membership subquery. The service role is used by Modal and is not shipped to the browser.

`ledger_hold(organization_id, job_id, credits, balance_kind)` runs in one transaction: lock the organization's ledger rows, compute available, insert the pending debit, or raise `balance_insufficient`. The concurrency check counts `jobs` in `queued` or `running` for that organization inside the same transaction.

Indexes: `jobs (organization_id, status)`, `jobs (episode_id, created_at desc)`, `facts (episode_id, still_true)`, `shots (episode_id, number)`.

## Frontend Architecture

### Component Architecture

#### Component Organization

```text
src/components/studio/     shell, rail, top bar, tasks
src/components/script/     raw editor, rewrite, ledger, lock
src/components/assets/     cards, sheet approval
src/components/shots/      list, inspector, blocked row
src/components/player/     preview and film
src/components/settings/   members, packs, billing
```

#### Component Template

```typescript
export function BlockedRow({ reason, href }: { reason: string; href: string }) {
  return (
    <div role="status">
      <p>{reason}</p>
      <a href={href}>Fix this</a>
    </div>
  );
}
```

A blocked or failed state uses text, not color alone.

### State Management Architecture

#### State Structure

```typescript
export interface EpisodeJobs {
  episodeId: string;
  jobs: Job[];
}
```

#### State Management Patterns

- Server Components load the episode, shots, and ledger summary.
- TanStack Query polls `/api/episodes/{id}/jobs` every 3 seconds while any job is `queued` or `running`, and stops when none are.
- Editors keep unsaved keystrokes in component state and autosave with a debounced PUT.
- Do not mirror the fact ledger or the shot row into a global client store.

### Routing Architecture

#### Route Organization

```text
src/app/(public)/sign-in/page.tsx
src/app/(studio)/projects/page.tsx
src/app/(studio)/projects/new/page.tsx
src/app/(studio)/projects/[projectId]/page.tsx
src/app/(studio)/episodes/[episodeId]/raw/page.tsx
src/app/(studio)/episodes/[episodeId]/script/page.tsx
src/app/(studio)/episodes/[episodeId]/assets/page.tsx
src/app/(studio)/episodes/[episodeId]/shots/page.tsx
src/app/(studio)/episodes/[episodeId]/merge/page.tsx
src/app/(studio)/settings/page.tsx
src/app/api/**/route.ts
```

#### Protected Route Pattern

```typescript
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  return children;
}
```

### Frontend Services Layer

#### API Client Setup

```typescript
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) throw await response.json();
  return response.json() as Promise<T>;
}
```

The browser calls same-origin `/api` only.

#### Service Example

```typescript
export function recoverJob(jobId: string) {
  return api<Job>(`/api/jobs/${jobId}/recover`, { method: "POST" });
}
```

## Backend Architecture

### Service Architecture

The product process is the Next.js server. Workers are Modal functions. There is no second product server.

#### Function Organization

```text
modal/app.py                 Modal app and image with ffmpeg
modal/stages/submit.py       POST MuAPI, store request id, exit
modal/stages/ingest.py       GET result, copy file, update job
modal/stages/merge.py        ffmpeg grade, loudness, duck, titles
src/lib/gates/               pure checks
src/lib/jobs/enqueue.ts      transaction, then spawn
src/lib/ledger/              hold, void, purchase
src/lib/prompts/build.ts     prompt view of a shot or asset
src/app/api/                 route handlers
```

#### Function Template

```python
@app.function(image=image, timeout=120, secrets=[muapi_secret, supabase_secret])
def submit_stage(job_id: str) -> None:
    job = load_job(job_id)
    if job["status"] != "queued":
        return
    mark_running(job_id)
    body = build_provider_body(job)
    result = post_muapi(job["muapi_endpoint"], body, webhook_url())
    save_request_id(job_id, result["request_id"])
```

`submit_stage` returns after the POST. It does not poll. `ingest` is the only function that downloads media. `merge` timeout is 15 minutes because ffmpeg work is local to the container. Provider renders are not.

### Database Architecture

#### Schema Design

The schema in the Database Schema section is the one to migrate. First migration is Epic 1 tables: organizations, memberships, projects, seasons, episodes, jobs, ledger, model catalog. Later epics add facts, assets, shots, lines, takes, and merges in the migration that the story needs. Do not apply the full schema before the story that uses it.

#### Data Access Layer

```typescript
export async function enqueueVideo(shotId: string, userId: string): Promise<Job> {
  const gate = await assertShotReady(shotId, "video");
  if (!gate.ok) return refuse(gate.code);
  const job = await ledgerHoldAndInsert(gate);
  await spawnSubmit(job.id);
  return job;
}
```

User-scoped reads go through the Supabase server client so RLS applies. Ledger holds and ingest updates use a server module that is not imported by client components. The service role key is read inside `src/lib/supabase/admin.ts`, which has no `"use client"` path.

### Authentication and Authorization

#### Auth Flow

```mermaid
sequenceDiagram
    participant Browser
    participant Next as Next.js
    participant Auth as Supabase Auth
    Browser->>Next: Sign in
    Next->>Auth: Password or magic link
    Auth-->>Browser: Host-only session cookie
    Browser->>Next: Studio request
    Next->>Next: getUser in the layout
    Next->>Auth: Query with the user JWT
    Auth-->>Next: Rows allowed by RLS
```

#### Middleware/Guards

```typescript
export async function requireMember(): Promise<{ userId: string; organizationId: string; role: "owner" | "member" }> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new ApiError("unauthenticated", 401);
  const membership = await loadMembership(data.user.id);
  if (!membership) throw new ApiError("forbidden", 403);
  return membership;
}
```

Checkout and concurrency changes call `requireMember` and then require `role === "owner"`.

## Source Tree

```text
dramabox/
├── src/
│   ├── app/
│   │   ├── (public)/sign-in/
│   │   ├── (studio)/
│   │   └── api/
│   ├── components/
│   ├── lib/
│   │   ├── gates/
│   │   ├── jobs/
│   │   ├── ledger/
│   │   ├── prompts/
│   │   └── supabase/
│   └── styles/
├── modal/
│   ├── app.py
│   ├── stages/
│   └── requirements.txt
├── supabase/migrations/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── docs/
├── .env.example
├── package.json
└── README.md
```

`docs/reference/huobao-drama/` is reference material only. It is not a workspace package, and no import path may enter it.

## Development Workflow

### Local Development Setup

#### Prerequisites

```bash
node --version   # 22 or newer
python --version # 3.12 for the Modal package
npx supabase --version
```

#### Initial Setup

```bash
npx create-next-app@16.4.6 . --typescript --tailwind --app --eslint
npm install
npx supabase start
npx supabase db reset
cp .env.example .env.local
```

Fill `.env.local` with local Supabase keys and a MuAPI sandbox key. Leave Paystack and Modal empty until those stories.

#### Development Commands

```bash
npm run dev
npm test
npm run test:e2e
npx supabase db reset
modal run modal/app.py   # only after the worker story, with a sandbox key
```

The Next.js process is both UI and API. There is no separate backend command.

### Environment Configuration

#### Required Environment Variables

```bash
# Browser-safe
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=

# Server only
SUPABASE_SERVICE_ROLE_KEY=
MUAPI_API_KEY=
MUAPI_WEBHOOK_TOKEN=
MODAL_TOKEN_ID=
MODAL_TOKEN_SECRET=
PAYSTACK_SECRET_KEY=
CRON_SECRET=
```

`NEXT_PUBLIC_` is limited to the Supabase URL and the anon key. A pull request that adds a provider secret to that prefix fails review.

## Deployment Architecture

### Deployment Strategy

**Frontend Deployment:**

- **Platform:** Vercel
- **Build Command:** `next build`
- **Output Directory:** Vercel default
- **CDN/Edge:** Vercel static assets. Studio pages are dynamic because they are per-organization

**Backend Deployment:**

- **Platform:** Vercel for routes, Modal for workers, Supabase for data
- **Build Command:** Modal deploys with `modal deploy modal/app.py` from CI when `modal/` changes
- **Deployment Method:** Vercel Git integration. Migrations applied with the Supabase CLI against the linked project before the app deploy

### CI/CD Pipeline

```yaml
name: ci
on: [pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npm test
```

End-to-end runs on `main` against the staging project. Production Paystack stays in test mode until Story 8.2 has a passing replay test.

### Environments

| Environment | Frontend URL | Backend URL | Purpose |
| --- | --- | --- | --- |
| Development | http://localhost:3000 | http://localhost:3000/api | Local Supabase and MuAPI sandbox |
| Staging | staging host on Vercel | same host `/api` | Sandbox MuAPI, Paystack test keys |
| Production | production host | same host `/api` | Live MuAPI and live Paystack after Story 8.2 |

## Security and Performance

### Security Requirements

**Frontend Security:**

- CSP Headers: default Next.js headers, no unsafe inline except the framework nonce
- XSS Prevention: React text escaping. Titles rendered in ffmpeg are passed as filter arguments, not as a shell string
- Secure Storage: session cookie is HttpOnly via Supabase SSR. No provider token in localStorage

**Backend Security:**

- Input Validation: Zod on every write and both webhooks
- Rate Limiting: concurrency cap plus one rewrite at a time per episode
- CORS Policy: same origin only. Webhooks are server-to-server and ignore CORS

**Authentication Security:**

- Token Storage: Supabase cookie, host-only
- Session Management: `getUser` on the server, not a trusted client claim
- Password Policy: Supabase Auth defaults until the owner sets a stricter policy

The MuAPI webhook path token is 32 random bytes, URL-safe. A wrong token returns 404. Ingest still discards the body and GETs the prediction. Paystack uses the HMAC. Service-role calls are limited to ingest, merge, and the ledger SQL that must bypass a user session.

### Performance Optimization

**Frontend Performance:**

- Bundle Size Target: the studio route's client JavaScript stays under 200 KB gzipped, excluding the player
- Loading Strategy: Server Components for lists. Client islands for editors and the player
- Caching Strategy: no cache on episode pages. Job polling is the freshness path

**Backend Performance:**

- Response Time Target: enqueue routes return in under 2 seconds after the debit transaction, excluding Modal cold start, which must not be awaited past spawn
- Database Optimization: the indexes in the schema section. Ledger lock is per organization, not global
- Caching Strategy: none. The model catalog is a small table read inside the quote

## Testing Strategy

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

## Coding Standards

### Critical Fullstack Rules

- **No Huobao imports:** Nothing under `docs/reference/huobao-drama/` is imported, copied, or adapted into `src/` or `modal/`.
- **Secrets:** Provider keys are read in server modules only. A client component that imports them is a defect.
- **Enqueue only through the job service:** Routes do not call MuAPI or Modal directly.
- **Video after gates:** `enqueue` for `motion` and `video` calls `assertShotReady` first. A blocked shot returns 409 and inserts nothing.
- **One debit per submit:** Recover and webhook retries must not insert a debit. The unique `muapi_request_id` index is the backstop.
- **Prompt builder:** UI code does not concatenate model prompts. It displays `buildShotPrompt` output. That builder omits `sound_cue`. It does not read files under `docs/reference/`.
- **Ledger math:** Balance checks live in `ledger_hold`. Do not add a `balance` column and update it from the app.
- **Aspect ratio:** Insert-only. Updates to `projects.aspect_ratio` are rejected by a trigger.
- **Service role:** `src/lib/supabase/admin.ts` is the only module that creates that client.
- **ffmpeg arguments:** Pass title text as arguments to the Modal function. Do not interpolate it into a shell command.

### Naming Conventions

| Element | Frontend | Backend | Example |
| --- | --- | --- | --- |
| Components | PascalCase | — | `BlockedRow.tsx` |
| Hooks | camelCase with use | — | `useEpisodeJobs.ts` |
| API routes | — | kebab-case segments | `/api/jobs/{id}/recover` |
| Database tables | — | snake_case plural | `spoken_lines` |
| Domain types | PascalCase in `src/lib/domain` | same types | `JobStatus` |

## Error Handling Strategy

### Error Flow

```mermaid
sequenceDiagram
    participant UI
    participant API as Next.js
    participant DB as Postgres
    UI->>API: Action
    alt validation or gate
        API-->>UI: 4xx ApiError
        UI->>UI: Show message and leave the row
    else worker failure
        API->>DB: Job failed or recoverable
        UI->>API: Poll jobs
        API-->>UI: Row with failureReason
    end
```

### Error Response Format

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

### Frontend Error Handling

```typescript
export function messageFor(error: ApiError): string {
  return error.error.message;
}
```

`recoverable` shows Recover. `balance_insufficient` shows the pack link to the owner and a plain refusal to a member. `direction_blocked` stays on the shot row after the toast is gone.

### Backend Error Handling

```typescript
export function jsonError(code: string, message: string, status: number) {
  return Response.json(
    { error: { code, message, timestamp: new Date().toISOString(), requestId: crypto.randomUUID() } },
    { status },
  );
}
```

Unhandled exceptions become `internal` with no vendor body in the message. The vendor body is stored on the job, not returned wholesale.

## Monitoring and Observability

### Monitoring Stack

- **Frontend Monitoring:** Vercel Web Analytics for page load, plus the job poll errors in the client log
- **Backend Monitoring:** Vercel runtime logs and Modal function logs, both with `job_id`
- **Error Tracking:** Failed and recoverable jobs are the product errors. A third-party tracker is not required for v1
- **Performance Monitoring:** Enqueue duration and ingest duration logged per stage

### Key Metrics

**Frontend Metrics:**

- Time from confirm to the job row appearing
- Count of recoverable rows shown
- JavaScript errors on the studio routes

**Backend Metrics:**

- Jobs by status and stage
- Continuity rejects that created no MuAPI request id
- Recoveries that did not create a second request id
- Ledger rows where `credit_charge <= amount_usd` on live debits
- Paystack references inserted more than once, which must stay at zero

A daily operator query on those four counts is the launch check. Alerting can be a later email on the same query.

## Checklist Results Report

Reviewed against `.bmad-core/checklists/architect-checklist.md` on 2026-11-30. This file is the frontend architecture as well as the backend architecture. There is no separate frontend document.

### Executive Summary

The architecture covers every epic: tenant isolation, the fact ledger, the direction gate, the spend order, recover-without-resubmit, one-face lip-sync, ffmpeg merge, and Paystack idempotency. Platform choices match the PRD. Model endpoint bodies stay in configuration because the catalog was not frozen.

Readiness: ready for Epic 1. Do not enable the production MuAPI key or live Paystack until the recover test and the webhook replay test exist.

### Category Statuses

| Category | Status | Notes |
| --- | --- | --- |
| 1. Requirements alignment | PASS | Gates, ledger, and workers map to the functional requirements |
| 2. Architecture fundamentals | PASS | Diagrams and the job state machine are specific enough to implement |
| 3. Technical stack | PASS | Versions are from the registry on the authoring date |
| 4. Data and API | PASS | Schema is migratable per epic. OpenAPI lists the routes stories call |
| 5. Security | PASS | RLS, secret placement, and both webhook checks are specified |
| 6. Gaps carried on purpose | PARTIAL | Model request bodies, pack prices, and the conflict-policy word list are content, not structure |

### Risks

- MuAPI webhooks have no documented signature. The path token plus an authenticated GET is the control. If MuAPI later publishes a signature, verify it as well.
- Ledger lock contention is per organization. A large batch inserts jobs in one transaction so the cap cannot be raced.
- ffmpeg title text must stay out of the shell. The merge function receives structured cue objects.

### Final Decision

**READY FOR EPIC 1.** Stories implement the migrations they need. They do not invent a second path to MuAPI.
