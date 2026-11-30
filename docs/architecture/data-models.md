# Data Models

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
