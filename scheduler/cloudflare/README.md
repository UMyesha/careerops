# CareerOps scheduler (Cloudflare Workers, free plan)

GitHub's native cron started only ~10 of ~620 expected `poll` runs over Dec 13–17 2026. This Worker triggers the
existing `poll` workflow every 10 minutes through GitHub's official `workflow_dispatch` API.

- **No public endpoint:** `workers_dev = false`, `preview_urls = false`, no routes; the fetch handler returns 404.
- **No overlap:** each tick skips if a `poll` run is already queued or in progress; GitHub's `concurrency: poll`
  group is a second guard.
- **End-to-end health:** Healthchecks.io is pinged by the poll when it *finishes*, not by this Worker. A broken
  Worker, expired token or failing workflow all show up as missed pings.
- **Native cron:** kept as a fallback. Runs it starts exit immediately if a poll started in the last 8 minutes.
- **Cost:** $0. Cron Triggers and Workers Logs are included in the free plan; ~4,320 invocations/month,
  each making 3 small requests to the GitHub API (well under the free limits).

## One-time setup (you do these steps; no credential ever goes into chat or the repository)

1. **Cloudflare account**: sign up at https://dash.cloudflare.com/sign-up (free plan; no payment method needed for Workers Free).
2. **GitHub fine-grained token** at https://github.com/settings/personal-access-tokens/new
   - Token name: `careerops-scheduler`; Expiration: up to 1 year (put a reminder in your calendar; Healthchecks will alert if it lapses)
   - Resource owner: your account; Repository access: **Only select repositories → careerops**
   - Repository permissions: **Actions → Read and write** (Metadata: read-only is added automatically). Nothing else.
   - Generate, then copy the token (you will paste it once, in step 4).
3. **Log Wrangler in to Cloudflare** (opens your browser to approve Wrangler's access to your Cloudflare account):
   ```powershell
   cd $HOME\CareerOps\scheduler\cloudflare; npx --yes wrangler@4.175.0 login
   ```
4. **Deploy, then store the token as an encrypted secret** (the prompt hides what you paste):
   ```powershell
   npx --yes wrangler@4.175.0 deploy
   ```
   ```powershell
   npx --yes wrangler@4.175.0 secret put GITHUB_TOKEN
   ```
5. Verify: within ~10 minutes, `gh run list -R UMyesha/careerops -w poll` shows `workflow_dispatch` runs; the
   Worker's logs (Cloudflare dashboard → Workers → careerops-scheduler → Logs) show `careerops_tick` outcomes.

## Changing or removing
- Pause: comment out `crons` in `wrangler.toml` and `deploy`, or delete the Worker in the dashboard.
- Rotate the token: create a new one (step 2), run `secret put GITHUB_TOKEN` again, then delete the old token on GitHub.
