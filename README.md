# Upness.ai

AI marketing + operations autopilot for ANY business (parlour, restaurant, cafe, clinic, hospital, gym, shop, real estate, coaching...).
Owner picks business type, adds details + website -> AI analyzes and configures payments, orders, followers, leads, content.

Every business type gets its OWN look and wording (fonts, colours, vocabulary, daily playbook): clinic, hospital, salon, cafe, restaurant, gym, retail, real estate, coaching, local services.

Sections: Overview, Leads, Appointments (booking automation), Orders & payments, Prescriptions (clinic/hospital), Notes, WhatsApp, Research, Marketing (short videos), Audience, Autopilot, Settings.

## Booking automation (how it works)
1. Every business gets a public booking page: `/book/<slug>` — customers pick day + slot themselves.
2. On booking, the customer instantly gets a WhatsApp confirmation (date, time, service).
3. Every morning 9:10 AM IST the scheduler sends: reminders for tomorrow's bookings, a "today" nudge, and a helpful no-show follow-up asking to rebook.
4. Doctors/businesses see everything in the dashboard: today's patients, upcoming, revenue, prescriptions, payments.

## WhatsApp connection (per business, in Settings -> WhatsApp)
- **Meta WhatsApp Cloud API (official)**: create an app at developers.facebook.com, add the WhatsApp product, register your number, then paste App ID + App Secret + Phone Number ID + permanent access token. Verify with one click. Your normal WhatsApp keeps working on your phone.
- **Third-party API**: any endpoint that accepts `POST {to, text}` with a Bearer key (AiSensy, Interakt, Wati, self-hosted...) works as a fallback.
- Set `WHATSAPP_VERIFY_TOKEN` in env and add the webhook `https://YOUR-APP/api/whatsapp/webhook` in Meta (customers can reply CANCEL to cancel).

## Admin panel (/admin)
Set ADMIN_EMAIL + ADMIN_PASSWORD env vars; log in at /admin. From there: dashboard and monitoring, users and
activity logs, businesses, **Plans & billing** (plans with setup + monthly charge — assign to clients, setup
invoice is created instantly, monthly invoices auto-generate on the 1st; mark paid/cancel; see who owes what),
per-section AI model routing (OpenRouter / Gemini / Anthropic), all API credentials (encrypted), homepage editor,
platform switches (sign-ups, maintenance, announcement, limits).

## Google sign-in
Google Cloud Console -> Credentials -> OAuth client (Web). Add the redirect URI shown in Admin -> Credentials,
then paste Client ID and Secret there.

Stack: Node 20, Express, PostgreSQL (`pg`), vanilla JS dashboard. Tables auto-create on first start.

## Deploy on Render
1. Push this folder to GitHub.
2. Render -> New -> Blueprint -> select repo (uses render.yaml).
3. Set env vars: DATABASE_URL (Neon or Render Postgres), ADMIN_EMAIL, ADMIN_PASSWORD, WHATSAPP_VERIFY_TOKEN.
4. Free plan sleeps when idle: ping `https://YOUR-APP.onrender.com/api/cron/tick?key=CRON_SECRET` every hour
   (cron-job.org) so daily autopilot runs. Paid plan runs the built-in scheduler on its own.

## Local
cp .env.example .env  # fill DATABASE_URL, then:
npm install && npm run dev
