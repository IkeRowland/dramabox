# Technical Assumptions

### Repository Structure: Single repository

One application repository. The DramaBox app is new code. `docs/reference/huobao-drama/` is a reference clone and is not a dependency. This is one deployable web app, not a set of independently versioned packages.

### Service Architecture

The product API is a Next.js application on Vercel. Modal runs one function per generation stage and the ffmpeg merge. Supabase is the system of record for tenants, production state, and files. MuAPI is called only from Modal or from a server path that never exposes the key. Paystack checkout and webhooks credit the ledger. Human approval is a status change on a row. The architecture is a modular monolith plus workers, not a fleet of product microservices.

### Testing Requirements

Unit and integration tests are required. Integration tests must fake MuAPI and Paystack. The first epic establishes a local test command. End-to-end coverage is required for the critical studio path before live billing: sign in, lock a script, reject a bad reverse shot with no charge, and credit a Paystack webhook once. Visual quality of model output is judged by the product gates, not by a pixel snapshot of a generated face.

### Additional Technical Assumptions and Requests

- Draft and final model ids are configuration filled from a MuAPI sandbox catalog. Stories must not hardcode an unconfirmed model id.
- The first Paystack pack sizes and the credit-to-currency rate are open. The rule that is not open: credit charge stays above `amount_usd`.
- The first concurrency number is a conservative default until batch sizes are measured, then it is updated. The cap itself ships before the first paid video batch.
- Script text uses a MuAPI chat model if the catalog has one. If it does not, script generation stops for a product decision before images are built.
- Voice and lip-sync are separate MuAPI steps. If either model is missing, an episode with spoken lines cannot be marked done.
- Vercel functions do not run ffmpeg and do not wait on video renders.
- Storage paths are prefixed by organization id.
- The shot row is the source of truth for identity, wardrobe, axis, speaker, and face box. The prompt is a view of that row.
- A written fictional-conflict policy ships before the first video job.
- Budget, the date of the first real MuAPI spend, the first paying customer, and the target episode length remain open and do not block the shell.
- Monitoring must show failed jobs, recovered deliveries, continuity rejects, and jobs whose credit charge is not above `amount_usd`.
