# Security and Performance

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
