# CareerOps

A personal, noncommercial early-career job-discovery system. It polls permitted job feeds and thousands of employers'
official public job boards every 10–360 minutes (adaptive), filters and scores listings deterministically for one candidate,
and sends one alert per relevant job to a private Discord server. It never applies, submits forms, or contacts anyone.

- Code is public; all candidate data, the job database and secrets are private (see `docs/PRIVACY.md`).
- Zero recurring cost: GitHub Actions (public repo), Turso free tier, Discord webhooks, Healthchecks.io free.
- Core discovery uses no AI. Optional on-demand analysis via Claude Code commands in `.claude/commands/`.

Docs: [ARCHITECTURE](docs/ARCHITECTURE.md) · [SOURCES](docs/SOURCES.md) · [SETUP](docs/SETUP.md) ·
[PRIVACY](docs/PRIVACY.md) · [ATTRIBUTION](docs/ATTRIBUTION.md) · [MANUAL_COVERAGE](docs/MANUAL_COVERAGE.md) ·
[ROADMAP](docs/ROADMAP.md)

```
npm ci && npm test
npm run poll -- --dry-run --db=file:./data/local.db   # live sources, no Discord
npm run health                                        # coverage, tiers, scheduler intervals, outbox
npm run export                                        # private CSV + searchable HTML in exports/
```

Data attribution: see [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md). Not affiliated with any employer or data source.
