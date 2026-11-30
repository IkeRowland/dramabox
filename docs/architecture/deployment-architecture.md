# Deployment Architecture

### Deployment Strategy

**Frontend Deployment:**

- **Platform:** Vercel
- **Build Command:** `next build`
- **Output Directory:** Vercel default
- **CDN/Edge:** Vercel static assets. Studio pages are dynamic because they are per-organization

**Backend Deployment:**

- **Platform:** Vercel for routes, Modal for workers, Supabase for data
- **Build Command:** Modal deploys with `modal deploy modal/app.py` from CI when `modal/` changes
- **Deployment Method:** Vercel Git integration. Migrations applied with the Supabase CLI against the linked project before the app deploy

### CI/CD Pipeline

```yaml
name: ci
on: [pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npm test
```

End-to-end runs on `main` against the staging project. Production Paystack stays in test mode until Story 8.2 has a passing replay test.

### Environments

| Environment | Frontend URL | Backend URL | Purpose |
| --- | --- | --- | --- |
| Development | http://localhost:3000 | http://localhost:3000/api | Local Supabase and MuAPI sandbox |
| Staging | staging host on Vercel | same host `/api` | Sandbox MuAPI, Paystack test keys |
| Production | production host | same host `/api` | Live MuAPI and live Paystack after Story 8.2 |
