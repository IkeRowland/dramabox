# Next Steps

### UX Expert Prompt

Read `docs/prd.md` and `docs/studio-experience.md`. Produce the UX specification for the English desktop studio: launcher, project, season and episode list, rail, five work surfaces, tasks, settings, and Paystack return. Specify blocked, empty, confirm, recover, and failed states for the direction gate, the hand-fail action, the lip-sync fail action, and the credit confirm dialog. Do not import Huobao source or copy its written prompts. Desktop only. WCAG 2.2 AA for controls.

### Architect Prompt

Read `docs/prd.md`, `docs/brief.md`, and `docs/studio-experience.md`. Write the architecture for an original Next.js, TypeScript, and Tailwind app on Vercel, with Supabase Auth, Postgres, Storage, and row-level security, Modal workers for each generation stage and ffmpeg, MuAPI as the only model vendor, and Paystack as the only payment vendor. Design the organization-scoped shot row, fact ledger, season continuity, job ledger, credit charge above `amount_usd`, continuity rejection without a video call, recover-before-resubmit, and one-face lip-sync. Do not import the Huobao Drama codebase. Leave unconfirmed model ids as configuration.
