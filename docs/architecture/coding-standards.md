# Coding Standards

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
