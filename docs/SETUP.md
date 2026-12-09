# Setup (one-time, ~30 minutes, $0)

Secrets go **only** into the local `.env` file (gitignored) — never into chat, issues, or commits.
Copy `.env.example` to `.env` first.

## 1. Discord (private server + webhooks)
1. Discord → **+** (Add a Server) → *Create My Own* → *For me and my friends* → name it e.g. "CareerOps".
2. Create text channels: `priority-jobs`, `big-tech`, `fintech`, `healthtech`, `startups`, `other-tech`, `internships`,
   `system-status`. (Channel → right-click → Edit Channel → Permissions: keep it private to you.)
3. For **each** channel: Edit Channel → **Integrations** → **Webhooks** → **New Webhook** → **Copy Webhook URL**.
4. In `.env`, set one line (single line of JSON):
   `DISCORD_WEBHOOKS_JSON={"priority-jobs":"https://discord.com/api/webhooks/...","big-tech":"...","fintech":"...","healthtech":"...","startups":"...","other-tech":"...","internships":"...","system-status":"..."}`
5. Test: `npm run notify:test` → each channel should receive a "🧪 CareerOps test message".

## 2. Turso (database, free tier)
1. Go to https://turso.tech → **Sign up** with GitHub (free "Starter" plan; no card).
2. Dashboard → **Create Database** → name `careerops`, closest location (e.g. `aws-us-east-1`).
3. Open the database → copy the **URL** (`libsql://careerops-<you>.turso.io`) → `.env` `DATABASE_URL=...`
4. **Create Token** (read & write, no expiry or a long expiry) → `.env` `DATABASE_AUTH_TOKEN=...`
5. Seed it (runs migrations + validates employers; ~25 min, can be repeated):
   `npm run discover:employers -- --limit=6000 --minutes=25`
   (Without the flag `--db`, commands use `DATABASE_URL` from `.env`.)

## 3. Healthchecks.io (dead-man's switch)
1. https://healthchecks.io → **Sign Up** (free Hobbyist plan).
2. **Add Check** → name "careerops-poll" → Schedule: *Period* **10 minutes**, *Grace* **30 minutes** → Save.
3. Copy its ping URL (`https://hc-ping.com/<uuid>`) → `.env` `HEALTHCHECK_PING_URL=...`
4. **Integrations** → **Discord** → follow the prompt to add it to your `system-status` channel. You'll be alerted if polling stops.

## 4. GitHub (public repo — code only)
After `npm run audit:public` passes, Claude creates `UMyesha/careerops` (public — required for unlimited free Actions
minutes) with your approval, pushes the code, then:
1. `npm run secrets:push -- --repo=UMyesha/careerops` (copies `.env` values + profile into encrypted Actions secrets via stdin).
2. Actions tab → enable workflows if prompted → **poll** → *Run workflow* (first run = baseline; you'll get a summary in
   `system-status` and only very recent top-priority jobs).
3. Actions → **discover-employers** → *Run workflow* once (afterwards it runs daily).

## 5. Your profile (local only)
Edit `profile/profile.yaml`: list verified skills, confirm project technologies, and optionally set work-authorization
fields (left `unknown` they are never assumed). Then `npm run profile:push -- --repo=UMyesha/careerops`.
