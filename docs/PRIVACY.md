# Privacy & security model

**Public:** source code, generic config, the employer watchlist (public company names/board tokens), docs, tests with
synthetic fixtures. **Private:** candidate profile, database (jobs, assessments, applications, analyses), exports, secrets.

| Asset | Where it lives |
|---|---|
| Candidate profile | `profile/profile.yaml` (gitignored) + `CANDIDATE_PROFILE_B64` Actions secret |
| Jobs, assessments, application tracking, AI analyses | Turso DB (auth token secret) / local `data/*.db` (gitignored) |
| Discord webhooks, Turso URL/token, Healthchecks URL | `.env` (gitignored) + Actions secrets |
| Exports | `exports/` (gitignored) |

Controls:
- `npm run audit:public` (also in CI without history): scans everything `git add -A` would publish plus full history and
  commit identities for webhooks, tokens, JWTs, private keys, emails, absolute user paths, private profile values, DB/export/
  resume/env files, oversized data files; checks workflows for pinned actions, top-level permissions, no `pull_request_target`.
- Workflow logs are aggregate counts only (no titles, scores, profile data); errors are scrubbed of URLs/tokens.
  No Actions artifacts or caches are used for data.
- Workflows: `contents: read` (keepalive: `actions: write` only), actions pinned to commit SHAs, `npm ci --ignore-scripts`,
  `persist-credentials: false`, jobs guarded to this repository owner, secrets only in schedule/dispatch jobs; CI has none.
- SSRF: https only; DNS-resolved addresses rejected if private/loopback/link-local/metadata; manual redirects re-validated
  each hop; shortlink resolution allowlisted.
- Untrusted content: HTML stripped, Discord mentions neutralized, length caps; Claude commands wrap job text in explicit
  untrusted-data delimiters. Scoring is deterministic and cannot be influenced by instructions in job text (tested).
- Commit identity: repo-local GitHub noreply email.
