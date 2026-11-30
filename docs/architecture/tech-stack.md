# Tech Stack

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
