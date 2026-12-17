import type { InStatement } from "@libsql/client";
import { loadAll } from "../config/load.js";
import { openDb, migrate, batchWrite } from "../db/client.js";
import { fetchAts, sourceKeyFor, type EmployerRef } from "../adapters/ats.js";
import { runFeed } from "../adapters/feeds.js";
import { classify } from "../core/classify.js";
import { boardsFromUrls, type Ats } from "../core/discovery.js";
import { configureHttp, fetchJson, httpStats, Semaphore } from "../core/http.js";
import { isCandidate } from "../core/assess.js";
import { normCompany } from "../core/text.js";
import { log } from "../core/log.js";
import { flags, loadDotenv } from "./args.js";
import { recordProcessUsage } from "../core/budget.js";

/**
 * Automatic employer discovery + validation (deterministic, no AI, no Claude usage).
 *  1. Collect candidate ATS boards from: permitted feed job URLs, and the CC BY-NC 4.0 curated company lists
 *     published by Riley-Dorrington/job-board-aggregator (factual company -> board token lists; private noncommercial use).
 *  2. Validate up to --limit candidates per run by fetching the official board.
 *  3. Boards with >= 1 US software-relevant listing => active (tier by volume); valid but no relevant listings =>
 *     active at the slow 'dormant' tier; invalid/404 => failed (re-checked after 60 days).
 * Usage: npm run discover:employers -- [--limit=500] [--minutes=25] [--no-riley]
 */

const RILEY_BASE = "https://raw.githubusercontent.com/Riley-Dorrington/job-board-aggregator/main/data";
const RILEY_FILES: Record<Ats, string | null> = { greenhouse: "greenhouse_companies.json", ashby: "ashby_companies.json", lever: "lever_companies.json", smartrecruiters: null };

function prettify(token: string): string {
  return token.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

async function main() {
  loadDotenv();
  // In GitHub Actions without a configured database, do nothing (avoids polling into a throwaway runner DB before setup).
  if (process.env.GITHUB_ACTIONS === "true" && !process.env.DATABASE_URL) {
    console.log(JSON.stringify({ event: "not_configured", detail: "DATABASE_URL secret not set; skipping" }));
    return;
  }
  const f = flags();
  const limit = Number(typeof f.limit === "string" ? f.limit : 400);
  const deadline = Date.now() + Number(typeof f.minutes === "string" ? f.minutes : 25) * 60_000;
  const cfg = loadAll();
  configureHttp({ "boards-api.greenhouse.io": 4, "api.lever.co": 3, "api.ashbyhq.com": 3, "raw.githubusercontent.com": 4 }, 3, 10);
  const db = openDb(typeof f.db === "string" ? f.db : undefined);
  await migrate(db);
  const now = new Date();
  const nowIso = now.toISOString();

  const known = new Set((await db.execute(`SELECT ats || ':' || lower(token) k FROM employers`)).rows.map((r) => String(r.k)));
  for (const e of cfg.employers) if (e.ats !== "none") known.add(`${e.ats}:${e.token.toLowerCase()}`);

  // ---- 1. collect candidates ----
  const inserts: InStatement[] = [];
  const add = (ats: Ats, token: string, name: string, origin: string) => {
    const k = `${ats}:${token.toLowerCase()}`;
    if (known.has(k) || !/^[\w.-]{2,80}$/.test(token)) return;
    known.add(k);
    inserts.push({
      sql: `INSERT OR IGNORE INTO employers (name, name_norm, ats, token, origin, status, next_check_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'candidate', ?, ?, ?)`,
      args: [name, normCompany(name), ats, token, origin, nowIso, nowIso, nowIso],
    });
  };
  let fromFeeds = 0;
  for (const s of cfg.sources.filter((x) => x.enabled && x.permission === "permitted" && x.kind !== "hn_algolia")) {
    try {
      const r = await runFeed(s, {});
      const boards = boardsFromUrls(r.jobs.map((j) => ({ url: j.url, company: j.company })));
      for (const b of boards.values()) {
        const before = inserts.length;
        add(b.ats, b.token, b.company, `discovered:${s.key}`);
        fromFeeds += inserts.length - before;
      }
    } catch (e) {
      log.warn("discover_feed_failed", { source: s.key });
    }
  }
  let fromRiley = 0;
  if (!f["no-riley"]) {
    for (const [ats, file] of Object.entries(RILEY_FILES) as [Ats, string | null][]) {
      if (!file) continue;
      try {
        const { data } = await fetchJson<string[]>(`${RILEY_BASE}/${file}`, { maxBytes: 5_000_000, timeoutMs: 60_000 });
        for (const token of data ?? []) {
          if (typeof token !== "string") continue;
          const before = inserts.length;
          add(ats, token, prettify(token), "discovered:riley-dorrington-ccbync");
          fromRiley += inserts.length - before;
        }
      } catch {
        log.warn("discover_riley_failed", { ats });
      }
    }
  }
  await batchWrite(db, inserts, 500);

  // ---- 2. validate a bounded batch (feed-discovered first, then the large lists) ----
  const batch = (
    await db.execute({
      sql: `SELECT id, name, ats, token, origin FROM employers WHERE status IN ('candidate','failed','empty') AND (next_check_at IS NULL OR next_check_at <= ?)
            ORDER BY CASE WHEN origin LIKE 'discovered:riley%' THEN 1 ELSE 0 END, id LIMIT ?`,
      args: [nowIso, limit],
    })
  ).rows;
  const sem = new Semaphore(16);
  let updates: InStatement[] = [];
  const counts = { active: 0, dormant: 0, empty: 0, failed: 0, deferred: 0 };
  // Chunked so progress is committed incrementally and a deadline (--minutes, default 25) is respected.
  let validated = 0;
  for (let i = 0; i < batch.length && Date.now() < deadline; i += 300) {
  const chunk = batch.slice(i, i + 300);
  validated += chunk.length;
  await Promise.all(
    chunk.map((row) =>
      sem.run(async () => {
        const ats = String(row.ats) as EmployerRef["ats"];
        const ref: EmployerRef = { name: String(row.name), ats, token: String(row.token), categories: ["other_tech"], priority: "low", tags: [] };
        try {
          const r = await fetchAts(ref);
          if (r.stats.total_listings === 0) {
            // Valid board that currently has no openings: NOT broken. Re-checked by discovery every 14 days.
            counts.empty++;
            updates.push({ sql: `UPDATE employers SET status = 'empty', validated_at = ?, validation_jobs = 0, relevant_jobs = 0, validation_error = NULL, next_check_at = ?, updated_at = ? WHERE id = ?`, args: [nowIso, new Date(now.getTime() + 14 * 864e5).toISOString(), nowIso, Number(row.id)] });
            return;
          }
          // Greenhouse exposes the real company name; feeds give it too. Ashby/Lever discovered from token lists keep a prettified token name.
          const realName = ats === "greenhouse" ? await greenhouseName(ref.token) : undefined;
          const name = realName || ref.name;
          const relevant = r.jobs.filter(isCandidate).length;
          const { category, tags } = classify(cfg.classification, { company: name, title: "" });
          const priority = relevant >= 3 ? "normal" : relevant >= 1 ? "low" : "dormant";
          counts[relevant ? "active" : "dormant"]++;
          updates.push({
            sql: `UPDATE employers SET name = ?, name_norm = ?, status = 'active', priority = ?, categories = ?, tags = ?, validated_at = ?, validation_jobs = ?, relevant_jobs = ?, validation_error = NULL, next_check_at = ?, updated_at = ? WHERE id = ?`,
            args: [name, normCompany(name), priority, JSON.stringify([category]), JSON.stringify(tags), nowIso, r.stats.total_listings, relevant, new Date(now.getTime() + 30 * 864e5).toISOString(), nowIso, Number(row.id)],
          });
        } catch (e) {
          const msg = String((e as Error).message).slice(0, 120);
          if (/HTTP (429|5dd)|network error|timeout/i.test(msg)) {
            // transient (rate limit / server error): stays a candidate, retried tomorrow — never marked broken
            counts.deferred++;
            updates.push({ sql: `UPDATE employers SET status = 'candidate', validation_error = ?, next_check_at = ?, updated_at = ? WHERE id = ?`, args: [msg, new Date(now.getTime() + 864e5).toISOString(), nowIso, Number(row.id)] });
            return;
          }
          counts.failed++;
          updates.push({
            sql: `UPDATE employers SET status = 'failed', validation_error = ?, next_check_at = ?, updated_at = ? WHERE id = ?`,
            args: [msg, new Date(now.getTime() + 60 * 864e5).toISOString(), nowIso, Number(row.id)],
          });
        }
      }),
    ),
  );
  await batchWrite(db, updates, 300);
  updates = [];
  }
  const totals = Object.fromEntries((await db.execute(`SELECT status, COUNT(*) c FROM employers GROUP BY status`)).rows.map((r) => [String(r.status), Number(r.c)]));
  log.info("discover_http", { hosts: httpStats });
  log.info("discover_complete", { new_from_feeds: fromFeeds, new_from_riley: fromRiley, validated_batch: validated, ...counts, totals });
  await recordProcessUsage(db, new Date(), false);
  db.close();
}

async function greenhouseName(token: string): Promise<string | undefined> {
  try {
    const { data } = await fetchJson<{ name?: string }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}`, { retries: 0, timeoutMs: 10_000 });
    return data?.name?.trim() || undefined;
  } catch {
    return undefined;
  }
}

void sourceKeyFor;
main();
