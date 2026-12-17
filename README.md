# Upness.ai

AI marketing + operations autopilot for ANY business (parlour, restaurant, clinic, gym, shop, real estate, coaching...).
Owner picks business type, adds details + website -> AI analyzes and configures payments, orders, followers, leads, content.

Sections: Overview, Leads, Research, Marketing (short videos), Orders & payments, Audience, Autopilot, Settings.
Stack: Node 20, Express, PostgreSQL (`pg`), vanilla JS dashboard. Tables auto-create on first start.

## Deploy on Render
1. Push this folder to GitHub.
2. Render -> New -> Blueprint -> select repo (uses render.yaml).
3. Set env vars: DATABASE_URL (Neon or Render Postgres), ANTHROPIC_API_KEY. Optional: SERPER_API_KEY, ELEVENLABS_API_KEY, RAZORPAY_KEY_ID/SECRET
   (owners can also add their own keys per business in Settings).
4. Free plan sleeps when idle: ping `https://YOUR-APP.onrender.com/api/cron/tick?key=CRON_SECRET` every hour
   (cron-job.org) so daily autopilot runs. Paid plan runs the built-in scheduler on its own.

## Local
cp .env.example .env  # fill DATABASE_URL, then:
npm install && npm run dev
