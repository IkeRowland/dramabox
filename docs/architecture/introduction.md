# Introduction

This document is the architecture for DramaBox, a paid multi-tenant short-drama studio. It covers the browser app, the product API, worker jobs, data, and the external vendors. Implementation follows this document together with `docs/prd.md` and `docs/studio-experience.md`.

The product shape is a modular monolith plus short-lived workers. The Next.js app owns every customer request, every permission check, and every credit decision. Postgres holds the shot, the fact ledger, and the job. Modal starts a generation and then exits. MuAPI renders. A later ingest step copies the finished file into Supabase Storage. The browser never holds a provider key and never waits on a render.

### Starter Template or Existing Project

Greenfield. Scaffold with the official `create-next-app` TypeScript and Tailwind options. Do not use T3, Turborepo, or any Huobao Drama file as the starter. `docs/reference/huobao-drama/` is a reference clone and is not a package dependency.

### Change Log

| Date | Version | Description | Author |
| --- | --- | --- | --- |
| 2026-11-30 | 0.1 | Fullstack architecture from the PRD. Versions pinned from the npm registry on this date. | Architect |
| 2026-11-30 | 0.2 | Added the reference production fields the research gates depend on: episode bindings, shot grammar, sound cues, covers, and reversible asset delete. | Architect |
