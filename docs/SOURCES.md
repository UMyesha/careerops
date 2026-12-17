# Sources and permissions

Each source is independently configurable in `config/sources.yaml` (enable flag, interval, permission, attribution).
Only `permission: permitted` + `enabled: true` sources are ever fetched (enforced in code and tests).

| Source | Layer | License / permission evidence (checked 2026-12) | Status |
|---|---|---|---|
| vanshb03/New-Grad-2027 `listings.json` | feed | MIT on the repository that contains the dataset; no extra data terms | enabled, 10 min |
| HeadcountLabs new-grad SWE `jobs.csv` | feed | ODbL 1.0 / DbCL; attribution "Headcount Labs" | enabled, 60 min |
| ambicuity/New-Grad-Jobs `jobs.json` | feed | published terms allow automated access; rows relayed from JobSpy/Indeed/LinkedIn scraping are **dropped** | enabled, 60 min |
| Hacker News "Who is hiring" (Algolia API) | feed | public API; comment text belongs to authors | enabled, 60 min |
| Greenhouse / Lever / Ashby / SmartRecruiters public job-board APIs | direct ATS | official, documented public endpoints for employers' own boards | enabled per employer |
| Riley-Dorrington/job-board-aggregator company lists | discovery seed | CC BY-NC 4.0 — used only to seed candidate board tokens in the private DB (noncommercial, attributed, not republished) | daily discovery |
| SimplifyJobs/New-Grad-Positions | feed | no license, no terms; permission request unanswered | **disabled** — manual browse |
| Agnikulu/Job-Postings | feed | no license | **disabled** — manual browse |
| zapplyjobs | feed | terms forbid re-feeding | rejected |
| Workday, Google, Meta, Apple, Goldman, Bloomberg, Citadel, LinkedIn, Indeed, Handshake… | — | no permitted API / bot protection | not monitored; see MANUAL_COVERAGE.md |

Manual browse links: https://github.com/SimplifyJobs/New-Grad-Positions · https://github.com/Agnikulu/Job-Postings

## Employer validation
An employer is counted as **monitored** only after a successful fetch of its official board. Identity checks
(`src/core/discovery.ts:verifyIdentity`): Greenhouse board name and SmartRecruiters company name must match; for Ashby/Lever
the full employer name must appear in the postings. The 2026-12-09 audit demoted 6 mismatches (e.g. a veterinary hospital on
the `fox` token, Wise Benefits on `wise`) and relabeled 8 boards that belonged to a differently-named company.
Auto-discovered boards keep the board's own name (Greenhouse) or a token-derived name (Ashby/Lever) — they are real official
boards, but the display name may be imperfect.

## Permission requests (optional, user-sent)
Draft text for asking Simplify/Agnikulu maintainers is in `docs/ROADMAP.md`. CareerOps never posts on your behalf.

## Alternative-opportunity sources (twice daily)
| Source | Access | Notes |
|---|---|---|
| Official program pages in `config/opportunities.yaml` | Plain HTTP GET, twice daily, robots.txt checked each run | Only extracted facts (status, deadline, dates, eligibility, pay mentions) are stored privately; no page content is republished. |
| CodePath Greenhouse board | Official public Job Board API | Titles matching fellow/teaching/TA/mentor/instructor/tutor/corps; senior titles skipped. |
| MLH 2027 season events | Official events page (structured data embedded in the page), twice daily | Name, dates, location, format, official site link. |
