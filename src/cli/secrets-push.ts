import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../config/load.js";
import { flags, loadDotenv } from "./args.js";

/**
 * Copies secrets from the local, gitignored .env (and profile/profile.yaml) into GitHub Actions secrets via `gh secret set`.
 * Values are passed on stdin — never on the command line, never printed.
 * Usage: npm run secrets:push -- --repo=<owner>/<name> [--profile-only]
 */
const KEYS = ["DATABASE_URL", "DATABASE_AUTH_TOKEN", "DISCORD_WEBHOOKS_JSON", "HEALTHCHECK_PING_URL"];

function setSecret(repo: string, name: string, value: string): boolean {
  const r = spawnSync("gh", ["secret", "set", name, "--repo", repo], { input: value, encoding: "utf8", stdio: ["pipe", "ignore", "pipe"] });
  if (r.status !== 0) console.log(`${name}: FAILED (${(r.stderr || "").split("\n")[0].replace(/\S{30,}/g, "[redacted]")})`);
  else console.log(`${name}: set`);
  return r.status === 0;
}

function main() {
  loadDotenv();
  const f = flags();
  const repo = typeof f.repo === "string" ? f.repo : "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("usage: npm run secrets:push -- --repo=<owner>/<name>");
  let ok = true;
  if (!f["profile-only"]) {
    for (const k of KEYS) {
      const v = process.env[k];
      if (!v) {
        console.log(`${k}: not in .env — skipped`);
        continue;
      }
      ok = setSecret(repo, k, v) && ok;
    }
  }
  const profile = resolve(ROOT, "profile/profile.yaml");
  if (existsSync(profile)) ok = setSecret(repo, "CANDIDATE_PROFILE_B64", Buffer.from(readFileSync(profile)).toString("base64")) && ok;
  else console.log("profile/profile.yaml not found — CANDIDATE_PROFILE_B64 skipped (Actions will use the generic example profile)");
  if (!ok) process.exitCode = 1;
}

main();
