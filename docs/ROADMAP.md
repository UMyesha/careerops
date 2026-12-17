# Roadmap & measured status

## Scheduling via Cloudflare + database write budget — 2026-12-17 (evening)
- Approved: Cloudflare Worker Cron Trigger (free) dispatches `poll.yml` every 10 min (`scheduler/cloudflare/`).
  Fine-grained PAT (this repo only, Actions read/write) stored as an encrypted Worker secret. No public endpoint.
  Overlap guard: skip if a poll run is queued/in progress. Native cron kept as fallback; it exits if a poll started <8 min ago.
- Database writes (measured on production, rows affected):
  | Run | Sources fetched | Rows written | Of which `sources` |
  |---|---|---|---|
  | Catch-up before fixes | 5,056 | 3,596 | 2,714 |
  | ~10 min later, before fixes | 2,704 | 1,832 | 1,095 |
  | First run after fixes (one-time rehash) | 4,398 | 1,667 | 1,345 |
  | ~10 min later, after fixes | 1,983 | **284** | 93 |
  At 284/run: ~1.2 M writes/month at a true 10-minute cadence (~12% of the free 10 M). Part of the 284 is
  backlog delivery (81 notification writes), so the long-run figure should be lower; to be re-measured over days.
- Fixes: change detection hashes only relevant candidate jobs (irrelevant-listing churn no longer rewrites
  source rows); a new ETag alone is no longer a write; ATS heartbeat 6 h → 20 h; indexes on notifications(job_id)
  and (status, created_at).
- Safeguards: month-to-date usage tracked in `meta` by every process; projection > 60% of a limit → economy 1
  (non-high tiers half as often); month-to-date > 85% → economy 2 (feeds + 10-minute tier only); #system-status
  notice on each mode change. Reads metered as rows returned (×3 safety for scans): ~17 k/run → ~74 M/month returned.
- Alerts: individual alerts for P0 and P1 regardless of an entry-level label (configurable:
  `alerts.individual_priorities`, `require_entry_signal_for`, `digest_interval_minutes`, `digest_max_lines`,
  `late_alert_hours`, `expire_alert_hours` in config/scoring.yaml). All relevant and stretch jobs stay stored and exportable.


### Scheduling (measured, Dec 13–17)
- GitHub Actions ran the 10-minute `poll` schedule only **10 times in ~4.3 days** (expected ~620). Gaps between scheduled runs:
  median ~15 h, minimum ~4 h, maximum ~20 h. Every run succeeded (≈7–8 min each, because nearly all sources were due).
- No overlapping runs (concurrency group `poll`). The workflow itself is healthy; GitHub simply does not start most
  scheduled runs for this repository. **GitHub cron alone cannot approach the 10-minute target.**
- Healthchecks.io: pings were sent but their result was not logged. Each run now logs `healthcheck_ping` with the HTTP
  status only. With 15-hour gaps the check (10 min period, 30 min grace) is expected to be "down" most of the time.
- Free alternatives (all $0; each needs the user's approval because a token with `actions:write` on this one repository
  would be stored outside GitHub):
  1. **Cloudflare Workers Cron Trigger** (user's own Cloudflare account; free plan includes cron triggers) calling
     `POST /repos/UMyesha/careerops/actions/workflows/poll.yml/dispatches` every 10 min with a fine-grained PAT
     (single repo, Actions: read & write only), stored as an encrypted Worker secret. Recommended.
  2. **cron-job.org** (free, 1-minute granularity) making the same request; the PAT is stored by that third party.
  3. **Windows Task Scheduler on this PC** running `npm run poll` locally every 10 min: no third party and no token
     outside the machine, but only works while the PC is on and awake (GitHub cron remains as a fallback).
- Mitigations already in place: stale-alert expiry (72 h), late alerts folded into digests (24 h), slot catch-up for the
  twice-daily digest, and every poll sends a due opportunity slot.

### Notification quality (334 alerts sent, 1,283 queued at review time)
- False positives found and fixed (regression tests in `tests/quality.test.ts`): ASIC / PCB / FPGA / design
  verification / heterogeneous integration / analog / RF / photonics / fluid systems / nuclear / propulsion titles,
  hardware "Test Engineer", "Project Developer". Software/QA/automation test roles and "Software … ASIC Tools" are kept.
- Volume: 268 of 334 sent alerts were P1 `other_tech`, half with no explicit early-career signal. New policy: individual
  alerts only for P0 and for P1 with an entry-level signal; all other qualifying jobs go to an hourly per-category
  digest (still one notification per job). Queue cleanup on Dec 17: 292 expired (>72 h), 697 to digests, 63 no longer
  qualifying, 542 individual pending.
- Re-scoring (`npm run rescore`, automatic in `poll` when profile/config/rules change): 23,671 open jobs in 212 s;
  659 demoted, 29 promoted; upgrade alerts only for never-notified recent jobs (de-duplicated).
- Incomplete profile: unlisted skills are treated as unknown, never as gaps; the skills score never drops below neutral
  until `skills.complete: true` is set in the private profile.

### Database (Turso free tier: 10 M writes / 500 M reads per month)
- Measured: ~4–10 k rows written per scheduled run. At the actual cadence this is <0.1 M/month; at a true 10-minute
  cadence the earlier estimate (≤2.7 M writes/month) still applies. A full rescore writes ~24 k rows (only after changes).

### Alternative opportunities (Phase 4, implemented 2026-12-17)
- `config/opportunities.yaml`: 14 official program pages (checked live: HTTP 200, readable, allowed by robots.txt),
  CodePath's official Greenhouse board, and MLH's official event list (NY/NJ/CT/PA in person, or online).
- Job postings already ingested from official ATS boards are classified as apprenticeship / fellowship / residency /
  internship / research / CodePath (ineligible, non-US and senior postings excluded).
- Digest at 8 AM and 6 PM ET to `#opportunities` (falls back to `#deadlines`); deadline reminders at 14/7/2 days and
  event reminders at 7/1 days to `#deadlines`. Facts are quoted from the official page; missing facts say so.
- Optional Claude research: `/careerops-opportunities` (on demand only; report saved locally).

## Phase 1 — MVP (code complete 2026-12-09; deployment pending account setup)
Measured locally on 2026-12-09 against live sources (dry run, local SQLite; Turso adds network latency — see risks):

| Measurement | Value |
|---|---|
| First full run (all 7,220 sources new) | 6 min 58 s · 7,468 HTTP requests · 1.26 GB · 54 throttled (recovered by host cool-down) |
| Steady-state run (~10 min after previous, 1,657 due) | 83 s · 1,776 requests · 1,456 × 304 Not Modified · 4 new jobs |
| Representative run with expanded tiers (10 min after previous) | 2,062 due · 69 s · 2,184 requests · 1,772 × 304 · 8 throttled · 12 new jobs · 620 rows written |
| DB rows written, steady runs | 95–620 per run (early runs include one-time status transitions) |
| Relevant jobs stored | 23,162 (≈ half Excluded as senior/ineligible but kept for review) |
| Cross-source duplicates merged | 1,149 confirmed; 125 potential (kept, labelled) |
| Employer posting date available | 99 % of stored jobs |
| Official posted compensation | 5,471 jobs (24 %); never estimated |
| First-run alerts (P0/P1, verified post ≤ 24 h) | 141 → 118 after the false-positive fixes; delivered ≤ 40 per run |

**Estimated free-tier usage (steady state):** ≤ 620 row writes/run × 4,320 runs ≈ 2.7 M/month (upper bound) (Turso limit 10 M);
~15 k rows returned/run ≈ 65 M/month (limit 500 M rows *scanned* — verify in the Turso dashboard after a week);
daily discovery ≈ 120 k writes/month. GitHub Actions: unlimited (public repo).

### Remaining setup (user)
See `docs/SETUP.md`: Discord server + webhooks, Turso DB + token, Healthchecks.io check, approve public repo creation,
fill verified skills in `profile/profile.yaml`.

### Known gaps / risks
- **First ingest on Turso** is slower than local SQLite (round trips). Recommended: run the first `npm run poll` locally
  against Turso (no time limit); Actions runs afterwards are incremental. A hard processing deadline defers the rest safely.
- GitHub cron delays (5–30 min) are measured, not prevented. Optional fix: external trigger (needs your approval of a token).
- Employers on Workday/custom sites (300 in the watchlist incl. Google, Meta, Apple, Amazon, Microsoft, JPMorgan, Goldman,
  Citadel, Bloomberg) are not directly monitored → docs/MANUAL_COVERAGE.md + feeds.
- Auto-discovered Ashby/Lever boards get a token-derived display name; industry of discovered employers is inferred from the
  company name only, so most land in "Other Tech" (big_tech/fintech/healthtech/startups are reliable for the curated watchlist).
- Stored assessments are not recomputed when rules change (only new/changed listings are re-assessed).
- 2,169 discovery candidates still pending validation (processed by the daily discovery workflow).

## Post-MVP order (as agreed)
1. **Coverage expansion**: description-based industry inference for discovered boards; `reassess` command; gentle official
   adapters for large employers' own JSON endpoints where terms permit (Amazon, Microsoft/Eightfold, Oracle HCM); Workday only
   if a permitted path exists; per-source latency comparison (first-seen deltas).
2. **Alternative opportunities**: deterministic program-page monitors (fellowships, apprenticeships, GSoC/LFX/Outreachy,
   MLH, CodePath, residencies) + optional Claude routine at 8 AM / 6 PM ET (2 of 15 daily runs, off by default, cached).
3. **Personalized intelligence**: deeper section parsing, skill-gap summaries per job (no aggregate demand reports).
4. **Dashboard & tracking UI**: local app over the DB (interim: `npm run export`, `npm run track`).
5. **Networking & interview prep**: `/careerops-network`, `/careerops-prep` (on demand, public info only, no outreach).
6. **Reliability**: weekly Turso dump backup to a private location, scheduling-latency report, cost check.

## Optional: permission request drafts (you decide whether to post; CareerOps never posts)
> Hi! I'm a new grad building a private, noncommercial tool that notifies only me about new listings. Would you be OK with
> it reading `listings.json` from this repository periodically (≤ every 10 min, with conditional requests)? I won't
> republish the data and will credit the repository. Happy to follow any terms you prefer. Thanks for maintaining this!
