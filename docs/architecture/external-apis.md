# External APIs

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
