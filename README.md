# Upness.ai

AI marketing + operations autopilot for ANY business (parlour, restaurant, clinic, gym, shop, real estate, coaching...).
Owner picks business type, adds details + website -> AI analyzes and configures payments, orders, followers, leads, content.

Sections: Overview, Leads, Research, Marketing (short videos), Orders & payments, Audience, Autopilot, Settings.
Stack: Node 20, Express, PostgreSQL (`pg`), vanilla JS dashboard. Tables auto-create on first start.

## Deploy on Render
1. Push this folder to GitHub.
2. Render -> New -> Blueprint -> select repo (uses render.yaml).
3. (Old note) Set env vars: DATABASE_URL (Neon or Render Postgres), ANTHROPIC_API_KEY. Optional: SERPER_API_KEY, ELEVENLABS_API_KEY, RAZORPAY_KEY_ID/SECRET
   (owners can also add their own keys per business in Settings).
4. Free plan sleeps when idle: ping `https://YOUR-APP.onrender.com/api/cron/tick?key=CRON_SECRET` every hour
   (cron-job.org) so daily autopilot runs. Paid plan runs the built-in scheduler on its own.

## Local
cp .env.example .env  # fill DATABASE_URL, then:
npm install && npm run dev

## Admin panel (/admin)
Set ADMIN_EMAIL + ADMIN_PASSWORD env vars; log in at /admin. From there: dashboard and monitoring, users and
activity logs, businesses, per-section AI model routing (OpenRouter / Gemini / Anthropic), all API credentials
(encrypted), homepage editor, platform switches (sign-ups, maintenance, announcement, limits).

## Google sign-in
Google Cloud Console -> Credentials -> OAuth client (Web). Add the redirect URI shown in Admin -> Credentials,
then paste Client ID and Secret there.

## WhatsApp automation
Every business type runs the same engine with its own workflow (see lib/wa/workflows.js): clinic and salon
appointments, restaurant orders and table bookings, retail orders, gym trials, site visits, demo classes, service jobs.
Customer books on WhatsApp -> confirmation -> optional advance/fee payment link -> reminders -> visit completed by the owner
-> prescription / notes + fee link -> follow-up. Admin -> Credentials: WhatsApp (Meta Cloud API) and Razorpay webhook secret.
Webhooks: /api/webhooks/whatsapp and /api/webhooks/razorpay. Ping /api/cron/tick?key=CRON_SECRET every 5 minutes on free hosting.
