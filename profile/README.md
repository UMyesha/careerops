# profile/ (private)

Everything in this folder except this README is gitignored. Copy `config/profile.example.yaml` to `profile/profile.yaml`.

- `skills.verified`: only skills you can demonstrate. Alerts match against this list only.
- Project `technologies_confirmed: true` only after you confirm the listed technologies.
- Work-authorization fields may stay `unknown`; affected listings are marked Uncertain, never excluded.
- Push to GitHub Actions with `npm run profile:push -- --repo=<owner>/<repo>` (stored as an encrypted secret, never committed).
