# Upness.ai

AI marketing & operations autopilot for small businesses. Express + PostgreSQL + vanilla JS.

| URL | What |
|---|---|
| `/` | SEO homepage (server-rendered, editable from admin) |
| `/app` | Customer app (email or Google sign-in) |
| `/admin` | Admin panel |

## Deploy
1. Create a PostgreSQL database (Neon / Render).
2. Set env vars: `DATABASE_URL`, `JWT_SECRET`, `PUBLIC_URL` (your final https URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
3. `npm install && node server.js` (tables are created automatically).
4. Open `/admin`, log in, go to **API & credentials** and paste your keys. No keys live in env or in the user app.

## Admin panel
- **Dashboard**: users, clients, leads, revenue, AI calls/failures/tokens, signups chart, recent activity, setup checklist.
- **Users**: search, suspend/re-activate, make admin, reset password, delete, full per-user activity log.
- **Clients**: every business with leads, orders, content, autopilot runs, followers, logs; toggle/run autopilot; delete.
- **Activity logs**: sign-ins, signups, AI actions, orders, admin changes. Filter and export CSV.
- **AI & models**: pick provider + model per section (analysis, research, content, leads, growth, agent, fallback) plus fal.ai image/video and ElevenLabs models. "Load OpenRouter model list" gives autocomplete. Test button per section. Recent AI calls table.
- **API & credentials**: Google OAuth, Gemini, OpenRouter, Anthropic (optional), ElevenLabs, fal.ai, Serper, Razorpay. Encrypted (AES-256-GCM) in the DB, never sent back to the browser, test button per service.
- **Homepage & SEO**: edit hero, highlights, features, steps, FAQ, footer, custom CSS; title/description/keywords/OG image/canonical/robots with length hints.
- **Site settings**: name, accent colour, GA4 / GTM / Meta Pixel IDs, close sign-ups, maintenance mode.

## Google sign-in
Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID → *Web application*.
Add the **Authorized redirect URI** shown in Admin → API & credentials (it is `PUBLIC_URL/api/auth/google/callback`), then paste the Client ID and Secret there. The "Continue with Google" button appears automatically.
Signing in with `ADMIN_EMAIL` via Google also gives admin rights.

## AI routing
- Research → Gemini (with Google Search grounding, sources saved). Content, leads, growth, agent → any OpenRouter model. If a model fails, the fallback model runs; if no key is set the built-in templates are used.
- The **AI agent** (user app) uses OpenRouter tool-calling: add/score leads, orders, payment links, research, content, follower logs. It has no delete tools.
- Content types: short-video scripts, social posts, SEO articles; cover images and video clips (fal.ai), voiceover (ElevenLabs).

## SEO
Server-rendered homepage with one H1, canonical, Open Graph/Twitter, JSON-LD (Organization, WebSite, SoftwareApplication, FAQPage), `/sitemap.xml`, `/robots.txt` (app, admin, API excluded). After launch set the canonical URL in Admin and submit the sitemap in Google Search Console.

## Notes
- Razorpay is now a platform-level account (set by admin), so payments go to that account. Per-client Razorpay would need a different design.
- Free hosting sleeps: ping `/api/cron/tick?key=CRON_SECRET` hourly for autopilot.
