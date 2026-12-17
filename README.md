# Upness.ai — Pro

AI marketing + operations autopilot for ANY business (parlour, restaurant, clinic, gym, shop, real estate, coaching...), now with a **full admin panel**, **Google OAuth 2.0 signup**, **multi-provider AI engine** and an **SEO-friendly customizable homepage**.

Owner picks business type, adds details + website → the AI agent analyzes and configures payments, orders, followers, leads, content. Admin monitors everything from one dashboard.

## What's inside

- **User dashboard**: Overview, Leads, Research, Marketing (short videos + AI voiceovers + AI cover images), Orders & payments, Audience, Autopilot, Settings
- **Dedicated admin console**:
  - `/admin/login` — separate admin-only login page (non-admin accounts are rejected, no user enumeration)
  - `/admin` — admin console (admins only; also available inside the app as the Admin tab)
  - **Dashboard** — site-wide monitoring: users, businesses, leads, revenue, AI calls, 14-day chart, provider status, system health
  - **Users** — promote/demote admins, suspend/activate, delete
  - **Clients** — every business with owner, counts, revenue; run the AI agent for any client, delete businesses
  - **Logs** — full user + client + AI-agent activity log with filters (login, business, leads, orders, AI, admin actions)
  - **Homepage** — customize the entire landing page (hero, features, pricing, testimonials, FAQ, footer + SEO meta/OG/canonical) without code
  - **AI & APIs** — ALL API credentials live here and **only here** (encrypted at rest, `.env` is never read for keys), per-section AI model routing, one-click connection tests, AI usage stats
- **Google OAuth 2.0** — one-click signup/login with Google (client id/secret configured in the admin panel)
- **AI engine** — every section can use its own model:
  - **Research** → Google Gemini (`gemini-2.5-flash` default)
  - **Analysis / Scripts / Lead scoring / Growth** → OpenRouter (you choose the model per section)
  - **Voiceovers** → ElevenLabs
  - **Cover images** → fal.ai (flux models)
  - Anthropic supported as an extra provider/fallback
  - If the chosen provider has no key, the engine automatically falls back to another configured provider. With no keys at all, preset fallbacks keep the product working.
- **SEO homepage** — server-rendered at `/` with meta/OG/Twitter tags, JSON-LD (Organization + SoftwareApplication + FAQPage), `robots.txt`, `sitemap.xml`, semantic HTML. Content managed from the admin panel.

## Stack

Node 20+, Express, PostgreSQL (`pg`), vanilla JS dashboard. Tables auto-create on first start; old installs are migrated automatically (role/google_id/activity_logs/site_settings/api_usage added).

## Deploy on Render

1. Push this folder to GitHub.
2. Render → New → Blueprint → select repo (uses render.yaml).
3. Set env vars: `DATABASE_URL` (Neon or Render Postgres), `JWT_SECRET`, `ENCRYPTION_KEY`. Provider API keys are **not** set in env — they are configured in the admin console after first login.
4. **First registered user automatically becomes admin** (or set `ADMIN_EMAIL` to force the admin email). Then open `/admin/login` → log in with that account → configure everything.
5. Free plan sleeps when idle: ping `https://YOUR-APP.onrender.com/api/cron/tick?key=CRON_SECRET` every hour (cron-job.org) so the daily AI-agent runs. Paid plans run the built-in scheduler on their own.
6. **Upgrading over an old database?** `migrate()` self-heals legacy schemas: it adds every missing column (`role`, `provider`, `google_id`, …) via `ALTER TABLE … ADD COLUMN IF NOT EXISTS` **before** creating tables/indexes, so deploys that used to crash with `column "role" does not exist` recover automatically. Old rows keep working; existing data is untouched.

## Admin bootstrap

- **Easiest (2-minute admin):** set `ADMIN_EMAIL` + `ADMIN_PASSWORD` env vars → a ready admin account is auto-created on every boot (no signup needed). While `ADMIN_PASSWORD` stays set, that password is enforced — forgot it? change the env var and redeploy. Then open `/admin/login` and log in.
- If only `ADMIN_EMAIL` is set, that email becomes admin on register/login.
- If unset, the **first user to sign up on a fresh install becomes admin**.
- Admins can promote other users from Admin → Users.
- Dedicated admin login: `/admin/login` (accepts admin accounts only). Non-admins get the same generic error as a wrong password.

## Google OAuth setup (admin panel)

1. Google Cloud Console → create a project → **OAuth consent screen** (External).
2. **Credentials → Create OAuth client ID → Web application**.
3. Authorized redirect URI: `https://YOUR-DOMAIN/api/auth/google/callback` (and `http://localhost:3000/api/auth/google/callback` for local dev).
4. Copy Client ID + Secret → paste in Admin → AI & APIs → Google OAuth fields → Save.
5. The "Continue with Google" / "Sign up with Google" button is always visible on the login pages. Until the admin saves credentials, clicking it shows a hint instead of the Google flow — so configure step 4 to activate it.

## AI providers (Admin → AI & APIs)

| Feature | Provider | Get key at |
| --- | --- | --- |
| Research + fallback chat | Google Gemini | aistudio.google.com (API key) |
| Per-section chat models | OpenRouter | openrouter.ai/keys |
| Voiceovers | ElevenLabs | elevenlabs.io |
| Cover images | fal.ai | fal.ai/dashboard/keys |
| Live Google search | Serper.dev | serper.dev |
| Payment links | Razorpay | dashboard.razorpay.com |
| Optional chat fallback | Anthropic | console.anthropic.com |

**Model routing** — each section (analysis, research, scripts, leads, growth) gets its own provider + model. OpenRouter model IDs look like `anthropic/claude-sonnet-4.5`, `google/gemini-2.5-flash`, `openai/gpt-4o-mini`, `meta-llama/llama-3.3-70b-instruct`. Leave a model blank to use the default. "auto" picks the best configured provider for that section.

## Local

```bash
cp .env.example .env   # fill DATABASE_URL, JWT_SECRET
npm install
npm run dev            # http://localhost:3000
```

- `/` = SEO landing page (edit in Admin → Homepage)
- `/app` = dashboard (users + admin panel)
- `/admin/login` = admin-only login · `/admin` = admin console

## Env vars

| Var | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string |
| `JWT_SECRET` | yes (prod) | JWT + key-encryption base |
| `ENCRYPTION_KEY` | recommended | separate key for encrypting stored API keys |
| `ADMIN_EMAIL` | optional | force this email to be admin |
| `ADMIN_PASSWORD` | optional | with `ADMIN_EMAIL`: auto-creates the admin account on every boot (6+ chars, enforced while set) |
| `CRON_SECRET` | optional | protects `/api/cron/tick` |

**No provider key env vars** — OpenRouter, Gemini, ElevenLabs, fal.ai, Serper, Razorpay, Google OAuth and Anthropic credentials are managed **only** in the admin console (Admin → AI & APIs), stored AES-256-GCM encrypted in the database. On the first boot of an upgraded install, any legacy key env vars are imported once into the DB; after that the environment is ignored for provider keys.

## Security model

- Users NEVER see or set API keys — everything is provisioned centrally by the admin.
- Keys come **only** from the admin console — never from `.env` — are encrypted with AES-256-GCM before hitting the database and are never returned to any client (the admin panel only shows masked previews like `sk-or…f4a2`).
- JWT auth everywhere, per-IP rate limits (stricter on `/api/auth/admin-login`), admin routes double-checked against the DB on every request (instant suspension/promotion enforcement).
- All AI calls are logged to `api_usage` (section, provider, model, latency, errors) and shown in the admin panel. Admin console logins are logged as `admin_login`.
