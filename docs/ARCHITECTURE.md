# Architecture

```
GitHub Actions (public repo: code only)        Turso libSQL (private)            Discord (private server)
 poll.yml      every 10 min  ──► npm run poll ─► sources, employers, jobs,   ──► #priority-jobs #big-tech #fintech
 discover.yml  daily         ──► discover      job_sources, notifications,       #healthtech #startups #other-tech
 keepalive.yml monthly (re-enable schedules)   runs, applications, analyses      #internships #system-status
 ci.yml        push/PR (no secrets)            Healthchecks.io dead-man's switch (pinged start/success/fail)
Local only: profile/profile.yaml, exports/, .claude/commands (on-demand Claude analysis, cached by content hash)
```

## Poll cycle
1. **Plan**: permitted+enabled feeds; active watchlist boards (`config/employers.yaml`); validated boards discovered into the DB.
2. **Tiering** (`applyDynamicTiers`): interval per board from configured priority, recent relevant hiring (`last_new_job_at`),
   open relevant listings, industry relevance, reliability (failures ⇒ ×2ⁿ back-off) and a capacity budget.
3. **Due** (`isDue`): deterministic per-key slot staggering so load spreads evenly across 10-minute runs.
4. **Fetch**: bounded sliding window (≤ 2×global concurrency in flight), per-host semaphores, shared per-host cool-down after
   any 429 (honours Retry-After), conditional requests (ETag/Last-Modified), size caps, SSRF guard on every hop, run deadline
   (7 min) — unstarted sources are deferred to the next run.
5. **Process** (sequential, consistent): content-hash skip → normalize → relevance filter (`isCandidate`) → dedupe →
   assess (deterministic eligibility, skills, score, priority) → store → alert decision → outbox.
6. **Lifecycle**: a job closes only when absent from all its sources on successful fetches (official ⇒ `closed`,
   feed-only ⇒ `removed_upstream`). Failed fetches never close anything.
7. **Deliver** outbox → Discord; aggregate-only log line; runs row with timings and HTTP volume; Healthchecks ping.

## Deduplication classes
| Class | Rule | Effect |
|---|---|---|
| confirmed_duplicate | same ATS identity (`ats:token:id`) or same canonical URL (unless ATS ids differ) | merged; provenance kept in job_sources |
| separate_requisition | same company/title/location but different verified requisition ids | stored + alerted separately |
| potential_duplicate | fuzzy only (title Jaccard ≥ 0.9, location overlap, 45 days) | stored, labelled; not re-alerted if the similar job was alerted |
| reposted | same company/title reappears after the earlier one closed | stored, alerted as repost |
| reopened | same id reappears | no new alert unless P0/P1 |

## Delivery guarantee
At-least-once. Outbox rows: `pending → sending (timestamp) → sent (Discord message id via ?wait=true)`. Unique `dedupe_key`
(`job:<id>:new`) prevents duplicate enqueue. Transient failures retry (max 5); 429 waits `retry_after`; permanent 4xx ⇒ `dead`.
A row stuck in `sending` > 15 min (crash between send and commit) is resent **once**, prefixed "(retry — may be a duplicate)".
A missing webhook leaves alerts `pending` (never lost).

## Baseline
First system run: everything stored; alerts only for P0/P1 with a verified employer posting date ≤ 24 h; one summary to
#system-status. A source added later: jobs new to the whole system with a verified posting date ≤ 3 days still alert.

## Free-tier budgets
- **Actions**: public repo ⇒ unlimited standard-runner minutes. Scheduled runs can be delayed; actual intervals are recorded
  (`npm run health`). Keepalive prevents the 60-day auto-disable.
- **Turso free**: 5 GB, 500 M row reads, 10 M row writes / month; over-quota is blocked, not billed. Write minimization:
  unchanged sources skip all job writes; source rows written on material change, heartbeat 1 h (feeds) / 6 h (boards);
  only relevant jobs stored; batched writes. See ROADMAP for measured numbers.
- **Discord**: webhooks free; sends spaced 350 ms.
- **Claude Max**: never used by poll/discovery. Optional commands only, cached per job content hash.
