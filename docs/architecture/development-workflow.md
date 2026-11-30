# Development Workflow

### Local Development Setup

#### Prerequisites

```bash
node --version   # 22 or newer
python --version # 3.12 for the Modal package
npx supabase --version
```

#### Initial Setup

```bash
npx create-next-app@16.4.6 . --typescript --tailwind --app --eslint
npm install
npx supabase start
npx supabase db reset
cp .env.example .env.local
```

Fill `.env.local` with local Supabase keys and a MuAPI sandbox key. Leave Paystack and Modal empty until those stories.

#### Development Commands

```bash
npm run dev
npm test
npm run test:e2e
npx supabase db reset
modal run modal/app.py   # only after the worker story, with a sandbox key
```

The Next.js process is both UI and API. There is no separate backend command.

### Environment Configuration

#### Required Environment Variables

```bash
# Browser-safe
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=

# Server only
SUPABASE_SERVICE_ROLE_KEY=
MUAPI_API_KEY=
MUAPI_WEBHOOK_TOKEN=
MODAL_TOKEN_ID=
MODAL_TOKEN_SECRET=
PAYSTACK_SECRET_KEY=
CRON_SECRET=
```

`NEXT_PUBLIC_` is limited to the Supabase URL and the anon key. A pull request that adds a provider secret to that prefix fails review.
