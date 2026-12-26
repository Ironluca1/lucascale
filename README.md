# LucaScale (lucascale.xyz)

English landing page for LucaScale — Social Media & Meta Ads for brands.  
Contact form posts to Discord through a Cloudflare Worker secret (never exposed in the frontend).

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars
# Put Discord webhook URLs in .dev.vars (use fresh webhooks)
npm run dev
```

Open `http://localhost:8787`.

## Deploy to Cloudflare

1. Log in: `npx wrangler login`
2. **Rotate the Discord webhooks** if they were ever pasted in chat, then set the secrets:

```bash
npx wrangler secret put DISCORD_WEBHOOK_URL
npx wrangler secret put DISCORD_EMAIL_WEBHOOK_URL
npx wrangler secret put DISCORD_JOBS_WEBHOOK_URL
npx wrangler secret put DISCORD_TRAEBING_WEBHOOK_URL
npx wrangler secret put DISCORD_BOTTIN_WEBHOOK_URL
npx wrangler secret put DISCORD_APPLICATIONS_WEBHOOK_URL
```

3. Deploy:

```bash
npm run deploy
```

4. Custom domains `lucascale.xyz` and `www.lucascale.xyz` are already attached to the Worker.  
   If the apex does not resolve yet, point the domain’s nameservers to Cloudflare (or finish zone setup) so DNS can propagate.

**Live now:** https://lucascale.guild-subbie.workers.dev  
**Custom domain:** https://lucascale.xyz (after DNS is active)

## Security notes

- `DISCORD_WEBHOOK_URL` (contact form), `DISCORD_EMAIL_WEBHOOK_URL` (inbound email), `DISCORD_JOBS_WEBHOOK_URL` (jobs@), `DISCORD_TRAEBING_WEBHOOK_URL` (`luca.treabing@`, plus `luca.traebing@` / `luca.träbing@`), `DISCORD_BOTTIN_WEBHOOK_URL` (`luca.bottin@`), and `DISCORD_APPLICATIONS_WEBHOOK_URL` (in-app job applications) must only live in Worker secrets / `.dev.vars` (gitignored).
- Do not commit webhooks or put them in `public/` or client JS.
- After any accidental leak, regenerate the webhook in Discord Server Settings → Integrations → Webhooks.

## Business login

Accounts, messages, and the staff console live at `/business`. The hosted Supabase project is `lucascale` (`mnsvimnqcloswoukwuib`, eu-central-1). Its schema is the SQL in [`supabase/migrations`](supabase/migrations). Local keys are already in `.dev.vars`:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (safe for the browser)
- `SUPABASE_SECRET_KEY` (worker secret only)
- `TURNSTILE_SITE_KEY`

Before `npm run deploy`, put the same values on the worker with `npx wrangler secret put`. Auth redirects already allow `http://localhost:8787/business/`, `http://127.0.0.1:8787/business/`, `https://lucascale.xyz/business/`, and `https://www.lucascale.xyz/business/`. New accounts are confirmed without a separate confirmation email. The Turnstile secret stays in Supabase Auth captcha settings.

## Discord account connect

Applicants in the jobs Discord channel press **Connect account**, get a private link, and sign in or create a business account at `/business/connect`. The Worker then stores the Discord user ID and username on that profile. After sign-in, applicants see the Jobs tab with the open roles. Inbox, Community and Profile stay hidden for regular accounts until those areas are opened.

Each job at `/business/jobs/<slug>` has its own application: full name, optional phone, portfolio links, cover letter, a required PDF CV, and up to two optional PDF/PNG/JPG files. A linked Discord account is required. The Worker rejects unsigned or unlinked submissions, stores the application in the Supabase tables `job_applications` and `job_application_files`, keeps the CV and extra files in the private `job-applications` Storage bucket, and posts a Discord mention plus embed to `DISCORD_APPLICATIONS_WEBHOOK_URL`. The embed includes the stored Discord username and Discord ID. Applicants can apply once per job. Mail to `jobs@` stays a separate path.

The Discord application ID is `1585747740837806283`, the guild ID is `1585054231017164883`, and the jobs channel ID is `1585746708015480973`. Put these Worker secrets in `.dev.vars` locally and on the Worker before deploy:

- `DISCORD_PUBLIC_KEY`
- `DISCORD_BOT_TOKEN`

Invite the bot to the LucaScale server, set the Interactions Endpoint URL to `https://lucascale.xyz/api/discord/interactions`, then run `/post-connect` as an administrator. That command posts the English connect button in the jobs channel. Rotate the bot token if it was ever pasted in chat.

`npm run dev` builds the business app and starts the worker. `npm run deploy` builds it before upload.

## Inbound email

Catch-all for `@lucascale.xyz` is routed by Cloudflare Email Routing into this Worker’s `email()` handler, which:

1. Posts to Discord: `jobs@lucascale.xyz` → `DISCORD_JOBS_WEBHOOK_URL`; `luca.treabing@` → `DISCORD_TRAEBING_WEBHOOK_URL`; `luca.bottin@` → `DISCORD_BOTTIN_WEBHOOK_URL`; every other `@lucascale.xyz` address → `DISCORD_EMAIL_WEBHOOK_URL`. Personal mail includes the full body, headers, attachments and the original `.eml` when Discord’s size limits allow
2. For `jobs@`, stores the full message and attachments in the private `EMAILS` KV namespace (status starts as Received) and adds `https://lucascale.xyz/emails/jobs/<id>` to the Discord embed
3. For `jobs@`, sends an English confirmation from `jobs@` with the UUID as the job ID, a keep-private note, and a link to `/careers`. Auto-replies, bounces and `@lucascale.xyz` senders are skipped
4. Forwards every full message (including attachments/images) to `EMAIL_FORWARD_TO` (verified destination, currently `compagnoneluca20@gmail.com`)

The jobs viewer requires the signed-in owner account (`is_ironluca`). That account can also open **Emails** in `/business` for the jobs inbox overview, see each job ID, and set the status to Received, In review or Closed. Applicants can check a jobs status at `/careers` with the private job ID. The public lookup returns only the status, not the mail body or attachments. Personal mailboxes go to their own Discord channels with the full message. Other inbound mail stays Discord preview + Gmail only. Cloudflare R2 is not enabled on this account, so the private store is Workers KV. The staff console lists the countries where each account has connected.

Outbound confirmation mail uses Cloudflare Email Sending. On the Workers Free plan the Worker can only send to verified destination addresses; replies to arbitrary applicants need Workers Paid.

## Team status (public)

The home page **Team** section polls `GET /api/team` and shows Working/Away for Luca Bottin and Luca Träbing. Working is set only by the Windows desktop agent (`POST /api/presence` with `{ "source": "desktop" }`).

**Desktop app:** `cd desktop-app && npm run dist` → `LucaScale-Setup.exe` (NSIS, Desktop shortcut **LucaScale**, custom title bar). Autostart = tray + Working only. UI = live `/business`. Access = `desktop_app_access`. Too large for Worker assets — host via R2 later.

Info: https://lucascale.xyz/downloads/ · Sources: [`desktop-app/`](desktop-app/)

## Stack

- Cloudflare Workers + Static Assets (`public/`)
- Contact API: `POST /api/contact` → Discord embed
- Team API: `GET /api/team` · presence: `POST /api/presence`
- Email Routing catch-all → Worker → Discord embed
- Jobs mail viewer: `/emails/jobs/<id>` (owner login)
- Careers status: `/careers` (job ID lookup)
- Job applications: `POST /api/jobs/apply` · `GET /api/jobs/applications`
- Discord interactions: `POST /api/discord/interactions`
- Discord connect: `GET|POST /api/discord/connect`
