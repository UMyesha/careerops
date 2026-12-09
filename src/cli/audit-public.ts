import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import YAML from "yaml";
import { ROOT } from "../config/load.js";

/**
 * Privacy & security audit that MUST pass before any push to the public repository.
 * Scans: tracked + staged files, full commit history (diffs and author/committer identities), and workflow files.
 * Fails on: credentials/tokens/webhooks, personal emails, private profile values, forbidden file types (DB, exports,
 * resumes, .env, profile), oversized data files (possible upstream datasets), absolute local paths, unpinned actions,
 * risky workflow triggers. Prints file:line and rule only — never the matched secret.
 * Usage: npm run audit:public [-- --no-history]
 */

type Finding = { where: string; rule: string };
const findings: Finding[] = [];
const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });

const ALLOWED_EMAILS = [/@users\.noreply\.github\.com$/i, /^noreply@anthropic\.com$/i, /@example\.(com|org)$/i];
const RULES: { rule: string; re: RegExp }[] = [
  { rule: "discord-webhook", re: /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/i },
  { rule: "github-token", re: /\b(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|gh[osur]_[A-Za-z0-9]{30,})\b/ },
  { rule: "jwt-like-token", re: /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/ },
  { rule: "anthropic-or-openai-key", re: /\b(sk-ant-[A-Za-z0-9-]{20,}|sk-[A-Za-z0-9]{40,})\b/ },
  { rule: "healthchecks-ping-uuid", re: /hc-ping\.com\/[0-9a-f]{8}-[0-9a-f]{4}-/i },
  { rule: "turso-db-url", re: /libsql:\/\/[\w-]+-[\w-]+\.turso\.io/i },
  { rule: "private-key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { rule: "absolute-user-path", re: /[A-Za-z]:[\\/]+Users[\\/]+(?!<|\{|\$)[\w.-]+|\/home\/(?!runner\b)[\w.-]+\/|\/Users\/(?!<)[\w.-]+\// },
];
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const FORBIDDEN_PATHS: { rule: string; re: RegExp }[] = [
  { rule: "env-file", re: /(^|\/)\.env(\.|$)(?!example)/ },
  { rule: "database-file", re: /\.(db|sqlite|sqlite3|db-wal|db-shm)$/i },
  { rule: "private-profile", re: /^profile\/(?!README\.md$)/ },
  { rule: "export-or-backup", re: /^(exports|backups|data)\// },
  { rule: "resume-file", re: /(^|\/)resumes?\/|resume.*\.(pdf|docx?)$/i },
  { rule: "local-config-override", re: /^config\/.*\.local\.ya?ml$/ },
];

/** Values from the private profile that must never appear publicly (only distinctive values, >= 5 chars). */
function privateNeedles(): string[] {
  const p = resolve(ROOT, "profile/profile.yaml");
  if (!existsSync(p)) return [];
  const prof = YAML.parse(readFileSync(p, "utf8")) as Record<string, unknown>;
  const out = new Set<string>();
  const walk = (v: unknown, key = "") => {
    if (typeof v === "string") {
      const s = v.trim();
      if (s.length >= 5 && /^(school|name|links?|url|github|linkedin|resume_path|email|phone|summary|role|full_name)$/i.test(key) && !/^(unknown|true|false|case_by_case|full-time|example)/i.test(s)) out.add(s);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(prof);
  // generic values that legitimately appear in public code
  for (const g of ["New York, NY", "Computer Science", "healthcare", "Software Engineer"]) out.delete(g);
  return [...out];
}

function scanText(where: string, text: string, needles: string[]) {
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const r of RULES) if (r.re.test(line)) findings.push({ where: `${where}:${i + 1}`, rule: r.rule });
    for (const m of line.match(EMAIL_RE) ?? []) if (!ALLOWED_EMAILS.some((a) => a.test(m)) && !/\.(png|svg|js|ts)$/i.test(m)) findings.push({ where: `${where}:${i + 1}`, rule: "email-address" });
    for (const n of needles) if (line.toLowerCase().includes(n.toLowerCase())) findings.push({ where: `${where}:${i + 1}`, rule: "private-profile-value" });
  });
}

function main() {
  const noHistory = process.argv.includes("--no-history");
  const needles = privateNeedles();
  // tracked + untracked-but-not-ignored (= what `git add -A` would publish)
  const files = git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean);
  for (const f of files) {
    for (const r of FORBIDDEN_PATHS) if (r.re.test(f)) findings.push({ where: f, rule: r.rule });
    const abs = resolve(ROOT, f);
    if (!existsSync(abs)) continue;
    const size = statSync(abs).size;
    if (size > 400_000 && !/package-lock\.json$/.test(f)) findings.push({ where: f, rule: "large-file (possible upstream dataset)" });
    if (/^tests\/fixtures\//.test(f) && size > 50_000) findings.push({ where: f, rule: "fixture-too-large (trim to <= 5 records)" });
    if (/\.(png|jpe?g|gif|pdf|zip|gz)$/i.test(f)) continue;
    scanText(f, readFileSync(abs, "utf8"), /package-lock\.json$/.test(f) ? [] : needles);
  }
  // Workflows: least privilege + pinned actions + no risky triggers.
  for (const f of files.filter((x) => /^\.github\/workflows\/.*\.ya?ml$/.test(x))) {
    const t = readFileSync(resolve(ROOT, f), "utf8");
    if (/pull_request_target/.test(t)) findings.push({ where: f, rule: "workflow-pull_request_target" });
    if (!/^permissions:/m.test(t)) findings.push({ where: f, rule: "workflow-missing-top-level-permissions" });
    if (/permissions:\s*write-all/.test(t)) findings.push({ where: f, rule: "workflow-write-all" });
    for (const m of t.matchAll(/uses:\s*([^\s#]+)/g)) if (!/@[0-9a-f]{40}$/.test(m[1])) findings.push({ where: f, rule: `unpinned-action ${m[1]}` });
    if (/on:[\s\S]*pull_request/.test(t) && /secrets\./.test(t) && !/if:\s*github\.event_name\s*!=\s*'pull_request'|if:.*(schedule|workflow_dispatch)/.test(t)) findings.push({ where: f, rule: "workflow-secrets-reachable-from-pr" });
  }
  if (!noHistory) {
    let hasHistory = true;
    try {
      execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, stdio: "ignore" });
    } catch {
      hasHistory = false;
    }
    if (hasHistory) {
      for (const line of git("log", "--all", "--format=%H %ae %ce").split("\n").filter(Boolean)) {
        const [sha, ae, ce] = line.split(" ");
        for (const e of [ae, ce]) if (!ALLOWED_EMAILS.some((a) => a.test(e))) findings.push({ where: `commit ${sha.slice(0, 8)}`, rule: "commit-identity-email (use GitHub noreply)" });
      }
      const patch = git("log", "--all", "-p", "--no-color", "--format=commit %H");
      let sha = "";
      const blobLines: string[] = [];
      for (const l of patch.split("\n")) {
        if (l.startsWith("commit ")) sha = l.slice(7, 15);
        else if (l.startsWith("+") && !l.startsWith("+++")) blobLines.push(`${sha}\t${l.slice(1)}`);
        else if (l.startsWith("+++ b/")) {
          const p = l.slice(6);
          for (const r of FORBIDDEN_PATHS) if (r.re.test(p)) findings.push({ where: `history ${sha} ${p}`, rule: r.rule });
        }
      }
      for (const bl of blobLines) {
        const [s, text] = bl.split("\t");
        const before = findings.length;
        scanText(`history ${s}`, text ?? "", needles);
        for (let i = before; i < findings.length; i++) findings[i].where = `history ${s}`;
      }
    }
  }
  // Ensure the effective commit identity for this repo is non-personal (future commits).
  try {
    const email = git("config", "user.email").trim();
    if (!ALLOWED_EMAILS.some((a) => a.test(email))) findings.push({ where: "git config user.email", rule: "personal commit email would be published (set repo-local GitHub noreply)" });
  } catch {}

  const uniq = [...new Map(findings.map((f) => [`${f.where}|${f.rule}`, f])).values()];
  console.log(`audit:public scanned ${files.length} tracked files${noHistory ? "" : " + history"}; private-profile checks: ${needles.length ? "on" : "off (no profile/profile.yaml)"}`);
  if (!uniq.length) {
    console.log("PASS — no findings");
    return;
  }
  for (const f of uniq.slice(0, 200)) console.log(`FAIL ${f.rule} @ ${f.where}`);
  console.log(`${uniq.length} finding(s). Do NOT push until resolved.`);
  process.exitCode = 1;
}

main();
