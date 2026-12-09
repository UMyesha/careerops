import { loadAll } from "../config/load.js";
import { openDb, migrate } from "../db/client.js";
import { planSources, applyDynamicTiers } from "../core/pipeline.js";
import { flags, loadDotenv } from "./args.js";

/**
 * Coverage + reliability report (local/private: prints employer names only with --names).
 * Distinguishes known vs validated vs actually-monitored employers — a name in a config file is NOT counted as monitored.
 * Usage: npm run health [-- --db=file:./data/careerops.db] [--json]
 */
async function main() {
  loadDotenv();
  const f = flags();
  const cfg = loadAll();
  const db = openDb(typeof f.db === "string" ? f.db : undefined);
  await migrate(db);
  const q = async (sql: string, args: (string | number)[] = []) => (await db.execute({ sql, args })).rows;
  const one = async (sql: string, args: (string | number)[] = []) => Number(Object.values((await q(sql, args))[0] ?? { c: 0 })[0] ?? 0);
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 864e5).toISOString();

  // --- employer coverage ---
  const cfgDirect = cfg.employers.filter((e) => e.ats !== "none" && e.status === "active");
  const cfgManual = cfg.employers.filter((e) => e.ats === "none");
  const dbByStatus = Object.fromEntries((await q(`SELECT status, COUNT(*) c FROM employers GROUP BY status`)).map((r) => [String(r.status), Number(r.c)]));
  const planned = await planSources(db, cfg);
  const stateRows = new Map((await q(`SELECT * FROM sources`)).map((r) => [String(r.key), r as never]));
  applyDynamicTiers(planned, stateRows, cfg, now);
  const atsPlanned = planned.filter((p) => p.kind === "ats");
  // "successfully monitored" = an ATS source with a successful fetch in the last 24 h
  const monitoredOk = await one(`SELECT COUNT(*) c FROM sources WHERE kind = 'ats' AND last_success_at >= ?`, [dayAgo]);
  const failing = await q(`SELECT key, status, consecutive_failures FROM sources WHERE consecutive_failures > 0 OR status IN ('broken','stale','temp_unavailable')`);
  const neverFetched = atsPlanned.filter((p) => !stateRows.has(p.key)).length;
  const withRelevant = await one(`SELECT COUNT(*) c FROM sources WHERE kind = 'ats' AND relevant_listings > 0`);
  const discoveredRelevant = await one(`SELECT COUNT(*) c FROM employers WHERE status = 'active' AND relevant_jobs > 0`);

  // --- jobs & indirect coverage ---
  const jobsOpen = await one(`SELECT COUNT(*) c FROM jobs WHERE status = 'open'`);
  const companiesAll = await one(`SELECT COUNT(DISTINCT company_norm) c FROM jobs WHERE status = 'open'`);
  const companiesFeedOnly = await one(`SELECT COUNT(DISTINCT company_norm) c FROM jobs WHERE status = 'open' AND official = 0`);
  const byCategory = await q(`SELECT category, COUNT(*) jobs, COUNT(DISTINCT company_norm) companies FROM jobs WHERE status = 'open' GROUP BY category ORDER BY jobs DESC`);
  const byPriority = await q(`SELECT priority, COUNT(*) c FROM jobs WHERE status = 'open' GROUP BY priority ORDER BY priority`);
  const bySource = await q(`SELECT source_key, COUNT(*) c FROM job_sources WHERE removed_at IS NULL GROUP BY source_key ORDER BY c DESC LIMIT 12`);
  const dups = await one(`SELECT COUNT(*) c FROM (SELECT job_id FROM job_sources GROUP BY job_id HAVING COUNT(*) > 1)`);

  // --- tiers ---
  const tierHist: Record<string, number> = {};
  for (const p of atsPlanned) tierHist[`${p.interval} min`] = (tierHist[`${p.interval} min`] ?? 0) + 1;
  const expectedFetchesPerRun = Math.round(planned.reduce((a, p) => a + 10 / p.interval, 0));

  // --- scheduler & delivery ---
  const runs = await q(`SELECT trigger, started_at, finished_at, status, interval_since_prev_s, duration_ms, http_requests, http_throttled FROM runs WHERE started_at >= ? ORDER BY id`, [dayAgo]);
  const intervals = runs.map((r) => Number(r.interval_since_prev_s)).filter((x) => x > 0).sort((a, b) => a - b);
  const pct = (p: number) => (intervals.length ? Math.round(intervals[Math.min(intervals.length - 1, Math.floor(p * intervals.length))] / 60) : null);
  const durations = runs.map((r) => Number(r.duration_ms)).filter((x) => x > 0);
  const missed = intervals.filter((s) => s > 20 * 60).length;
  const outbox = Object.fromEntries((await q(`SELECT status, COUNT(*) c FROM notifications GROUP BY status`)).map((r) => [String(r.status), Number(r.c)]));
  const lastRun = (await q(`SELECT started_at, status FROM runs ORDER BY id DESC LIMIT 1`))[0];

  const report = {
    employers: {
      total_known: cfg.employers.length + Object.values(dbByStatus).reduce((a, b) => a + b, 0),
      validated_direct_integrations: atsPlanned.length,
      successfully_monitored_last_24h: monitoredOk,
      validated_but_not_yet_polled: neverFetched,
      with_relevant_vacancies_now: Math.max(withRelevant, discoveredRelevant),
      valid_boards_currently_empty: dbByStatus.empty ?? 0,
      discovery_candidates_pending_validation: dbByStatus.candidate ?? 0,
      discovery_rejected_invalid: dbByStatus.failed ?? 0,
      manual_monitoring_required: cfgManual.length,
      watchlist_direct: cfgDirect.length,
      failed_or_stale_integrations: failing.length,
    },
    indirect: { unique_employers_in_open_jobs: companiesAll, employers_seen_only_via_feeds: companiesFeedOnly, jobs_with_multiple_sources: dups },
    jobs: { open_relevant: jobsOpen, by_priority: Object.fromEntries(byPriority.map((r) => [String(r.priority), Number(r.c)])), top_sources: Object.fromEntries(bySource.map((r) => [String(r.source_key), Number(r.c)])) },
    by_industry: byCategory.map((r) => ({ category: String(r.category), jobs: Number(r.jobs), companies: Number(r.companies) })),
    polling: { tiers: tierHist, expected_fetches_per_10min_run: expectedFetchesPerRun, budget: cfg.scoring.polling.max_fetches_per_run },
    scheduler_24h: {
      runs: runs.length,
      interval_min_p50: pct(0.5),
      interval_min_p90: pct(0.9),
      interval_min_max: pct(1),
      gaps_over_20min: missed,
      run_seconds_avg: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 1000) : null,
      run_seconds_max: durations.length ? Math.round(Math.max(...durations) / 1000) : null,
      http_requests_total: runs.reduce((a, r) => a + Number(r.http_requests ?? 0), 0),
      http_throttled_total: runs.reduce((a, r) => a + Number(r.http_throttled ?? 0), 0),
      last_run: lastRun ? `${lastRun.started_at} (${lastRun.status})` : "never",
    },
    outbox,
    feeds: (await q(`SELECT key, status, last_success_at, last_data_change_at, consecutive_failures FROM sources WHERE kind = 'feed'`)).map((r) => ({ ...r })),
  };
  if (f.json) console.log(JSON.stringify(report, null, 2));
  else {
    const p = (t: string, o: unknown) => console.log(`\n== ${t} ==\n` + JSON.stringify(o, null, 2).replace(/[{}"]/g, "").replace(/\n\s*\n/g, "\n"));
    for (const [k, v] of Object.entries(report)) p(k, v);
    if (f.names && failing.length) p("failing", failing.map((r) => `${r.key} ${r.status} x${r.consecutive_failures}`));
  }
  db.close();
}

main();
