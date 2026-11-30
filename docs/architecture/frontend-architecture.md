# Frontend Architecture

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
