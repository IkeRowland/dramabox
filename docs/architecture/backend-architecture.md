# Backend Architecture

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
