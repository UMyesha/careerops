# Roadmap & measured status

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
