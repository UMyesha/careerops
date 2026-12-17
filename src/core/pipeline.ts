import type { InStatement } from "@libsql/client";
import type { AppConfig } from "../config/load.js";
import type { Category, SourceConfig } from "../config/schemas.js";
import { batchWrite, getMeta, j, n, setMetaStmt, type Db } from "../db/client.js";
import { fetchAts, fetchGreenhouseDetail, mapLever, sourceKeyFor, type EmployerRef } from "../adapters/ats.js";
import { runFeed } from "../adapters/feeds.js";
import { configureHttp, fetchJson, HttpError, isShortlinkHost, resolveShortlink } from "./http.js";
import { assess, isCandidate } from "./assess.js";
import { findMatch, RunIndex } from "./dedupe.js";
import { hash32, normCompany, normTitle, sha256, shortHash } from "./text.js";
import type { AdapterResult, Assessment, NormalizedJob } from "./types.js";
import { canonicalUrl, isAggregatorRedirect, parseAtsUrl } from "./url.js";
import { buildJobAlert, buildStatusMessage, safeText, type JobForAlert } from "../notify/format.js";
import { enqueue } from "../notify/discord.js";
import { log } from "./log.js";

// ------------------------------------------------------------------------------------------------
// Source planning
// ------------------------------------------------------------------------------------------------

export type PlannedSource =
  | { key: string; kind: "feed"; name: string; interval: number; important: boolean; feed: SourceConfig }
  | { key: string; kind: "ats"; name: string; interval: number; important: boolean; employer: EmployerRef };

export async function planSources(db: Db, cfg: AppConfig): Promise<PlannedSource[]> {
  const tiers = cfg.scoring.polling.tier_minutes;
  const out = new Map<string, PlannedSource>();
  for (const f of cfg.sources) {
    if (!f.enabled || f.permission !== "permitted") continue; // restricted/unclear sources are never fetched
    out.set(f.key, { key: f.key, kind: "feed", name: f.name, interval: f.poll_every_min, important: f.important, feed: f });
  }
  for (const e of cfg.employers) {
    if (e.ats === "none" || e.status !== "active" || !e.token) continue;
    const ref: EmployerRef = { name: e.name, ats: e.ats, token: e.token, categories: e.categories, priority: e.priority, tags: e.tags };
    out.set(sourceKeyFor(ref), { key: sourceKeyFor(ref), kind: "ats", name: e.name, interval: tiers[e.priority], important: e.priority === "high", employer: ref });
  }
  // Auto-discovered, validated employers from the private DB (config entries win; blacklist/pause respected).
  const blocked = new Set(cfg.employers.filter((e) => e.status !== "active" && e.ats !== "none").map((e) => `${e.ats}:${e.token.toLowerCase()}`));
  const rows = (await db.execute(`SELECT name, ats, token, categories, tags, priority FROM employers WHERE status = 'active'`)).rows;
  for (const r of rows) {
    const ref: EmployerRef = { name: String(r.name), ats: String(r.ats) as EmployerRef["ats"], token: String(r.token), categories: JSON.parse(String(r.categories)) as Category[], priority: String(r.priority) as EmployerRef["priority"], tags: JSON.parse(String(r.tags)) as string[] };
    const k = sourceKeyFor(ref);
    if (out.has(k) || blocked.has(k)) continue;
    out.set(k, { key: k, kind: "ats", name: ref.name, interval: tiers[ref.priority] ?? tiers.low, important: false, employer: ref });
  }
  return [...out.values()];
}

/** Deterministic staggering: a source is due when its (offset) slot boundary was crossed since the previous run. */
export function isDue(key: string, intervalMin: number, now: Date, prevRun: Date | undefined): boolean {
  if (!prevRun) return true;
  const off = hash32(key) % intervalMin;
  const slot = (d: Date) => Math.floor((Math.floor(d.getTime() / 60_000) + off) / intervalMin);
  return slot(now) !== slot(prevRun) || now.getTime() - prevRun.getTime() >= intervalMin * 60_000;
}

// ------------------------------------------------------------------------------------------------
// Run
// ------------------------------------------------------------------------------------------------

export interface RunOptions {
  trigger: string;
  now?: Date;
  /** Force all sources due (manual runs / tests). */
  forceAll?: boolean;
  /** Override adapter calls (tests). */
  fetchOverride?: (s: PlannedSource, ctx: { etag?: string; lastModified?: string }) => Promise<AdapterResult>;
  /** Skip network enrichment (shortlinks, official detail fetch). */
  offline?: boolean;
  onlySources?: string[];
  /** One-time local baseline seeding: no run deadline (never use in Actions). */
  noDeadline?: boolean;
  /** Free-tier economy mode (see core/budget.ts): 1 = non-high tiers polled half as often; 2 = feeds + high tier only. */
  economy?: 0 | 1 | 2;
}

export interface RunSummary {
  runId: number;
  status: "ok" | "partial" | "failed";
  sources_due: number;
  sources_ok: number;
  sources_failed: number;
  sources_not_modified: number;
  sources_unchanged: number;
  sources_deferred: number;
  jobs_seen_relevant: number;
  jobs_new: number;
  jobs_updated: number;
  jobs_removed: number;
  dups_confirmed: number;
  dups_potential: number;
  alerts_enqueued: number;
  baseline_suppressed: number;
  per_source: Record<string, { status: string; total?: number; relevant?: number; new?: number; error?: string }>;
  system_baseline: boolean;
}

interface SourceRow {
  key: string;
  status: string;
  last_success_at: string | null;
  last_failure_at: string | null;
  consecutive_failures: number;
  etag: string | null;
  last_modified: string | null;
  content_hash: string | null;
  baseline_done: number;
  alerted_status: string | null;
  last_data_change_at: string | null;
  last_new_job_at: string | null;
  relevant_listings: number | null;
  updated_at: string | null;
}

export async function runPoll(db: Db, cfg: AppConfig, opts: RunOptions): Promise<RunSummary> {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const pol = cfg.scoring.polling;
  configureHttp(pol.per_host_concurrency, pol.default_host_concurrency, pol.global_concurrency);
  const deadline = opts.noDeadline ? Number.POSITIVE_INFINITY : Date.now() + pol.run_deadline_seconds * 1000;
  const hardDeadline = deadline + 90_000;

  const prevRunIso = await getMeta(db, "last_run_started_at");
  const prevOkIso = await getMeta(db, "last_run_ok_at");
  const prevRun = prevRunIso ? new Date(prevRunIso) : undefined;
  const systemBaselined = (await getMeta(db, "system_baseline_done")) === "1";
  const deferred = new Set<string>(JSON.parse((await getMeta(db, "deferred_sources")) ?? "[]") as string[]);

  const runIns = await db.execute({
    sql: `INSERT INTO runs (trigger, started_at, interval_since_prev_s) VALUES (?, ?, ?)`,
    args: [opts.trigger, nowIso, prevRun ? Math.round((now.getTime() - prevRun.getTime()) / 1000) : null],
  });
  const runId = Number(runIns.lastInsertRowid);

  const planned = (await planSources(db, cfg)).filter((s) => !opts.onlySources || opts.onlySources.includes(s.key));
  const stateRows = new Map<string, SourceRow>();
  for (const r of (await db.execute(`SELECT * FROM sources`)).rows) stateRows.set(String(r.key), r as unknown as SourceRow);

  applyDynamicTiers(planned, stateRows, cfg, now);
  const high = pol.tier_minutes.high;
  if (opts.economy === 1) for (const s of planned) if (s.kind !== "feed" && s.interval > high) s.interval *= 2;
  const allowed = (s: PlannedSource) => opts.economy !== 2 || s.kind === "feed" || s.interval <= high;
  const due = planned.filter((s) => allowed(s) && (opts.forceAll || deferred.has(s.key) || !stateRows.has(s.key) || isDue(s.key, s.interval, now, prevRun)));
  // Priority order: feeds and high-priority boards first, so a deadline cut-off affects only the long tail.
  due.sort((a, b) => rank(a) - rank(b));

  const summary: RunSummary = {
    runId, status: "ok", sources_due: due.length, sources_ok: 0, sources_failed: 0, sources_not_modified: 0, sources_unchanged: 0, sources_deferred: 0,
    jobs_seen_relevant: 0, jobs_new: 0, jobs_updated: 0, jobs_removed: 0, dups_confirmed: 0, dups_potential: 0, alerts_enqueued: 0, baseline_suppressed: 0,
    per_source: {}, system_baseline: !systemBaselined,
  };
  const statusEvents: string[] = [];
  const index = new RunIndex();
  const nextDeferred: string[] = [];
  const budget = { detail: opts.offline ? 0 : pol.detail_fetch_limit_per_run, shortlinks: opts.offline ? 0 : 150 };

  // Bounded sliding window: at most FETCH_WINDOW fetches in flight; results are processed in order as they arrive
  // (sequential DB writes keep dedup consistent). The deadline is checked before each new fetch starts.
  const FETCH_WINDOW = Math.max(8, pol.global_concurrency * 2);
  const inflight: { s: PlannedSource; p: Promise<AdapterResult | Error> }[] = [];
  const launch = (s: PlannedSource) => {
    const st = stateRows.get(s.key);
    const ctx = { etag: st?.etag ?? undefined, lastModified: st?.last_modified ?? undefined };
    const p = (opts.fetchOverride ? opts.fetchOverride(s, ctx) : s.kind === "feed" ? runFeed(s.feed, ctx) : fetchAts(s.employer, ctx)).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
    inflight.push({ s, p });
  };
  const processOne = async (s: PlannedSource, r: AdapterResult | Error) => {
      const st = stateRows.get(s.key);
      if (r instanceof Error) {
        summary.sources_failed++;
        const ev = await recordFailure(db, s, st, r, now, cfg.scoring.health.failures_before_broken);
        summary.per_source[s.key] = { status: ev.status, error: scrub(r.message) };
        if (ev.alert) statusEvents.push(ev.alert);
        return;
      }
      summary.sources_ok++;
      // Change detection covers only the relevant candidate jobs (plus the full id set is checked for removals of
      // tracked jobs inside processSource). Edits to irrelevant listings on a large board no longer count as a change,
      // which avoids reprocessing and rewriting the source row (dominant Turso write cost, measured 2026-12-17).
      if (!r.stats.not_modified) r.content_hash = relevantHash(r);
      if (r.stats.not_modified || (st?.content_hash && st.content_hash === r.content_hash && st.baseline_done)) {
        if (r.stats.not_modified) summary.sources_not_modified++;
        else summary.sources_unchanged++;
        const ev = await recordSuccess(db, s, st, r, now, { changed: false, newJobs: 0 });
        summary.per_source[s.key] = { status: ev.status, total: r.stats.total_listings };
        if (ev.alert) statusEvents.push(ev.alert);
        return;
      }
      const pr = await processSource(db, cfg, s, st, r, now, index, systemBaselined, budget);
      summary.jobs_seen_relevant += pr.relevant;
      summary.jobs_new += pr.newJobs;
      summary.jobs_updated += pr.updated;
      summary.jobs_removed += pr.removed;
      summary.dups_confirmed += pr.dupsConfirmed;
      summary.dups_potential += pr.dupsPotential;
      summary.alerts_enqueued += pr.alerts;
      summary.baseline_suppressed += pr.baselineSuppressed;
      if (pr.incomplete) nextDeferred.push(s.key);
      const ev = await recordSuccess(db, s, st, r, now, { changed: true, newJobs: pr.newJobs, relevant: pr.relevant, keepHash: pr.incomplete });
      summary.per_source[s.key] = { status: ev.status, total: r.stats.total_listings, relevant: pr.relevant, new: pr.newJobs };
      if (ev.alert) statusEvents.push(ev.alert);
  };
  let idx = 0;
  while (idx < due.length || inflight.length) {
    while (idx < due.length && inflight.length < FETCH_WINDOW) {
      if (Date.now() > deadline) {
        for (; idx < due.length; idx++) nextDeferred.push(due[idx].key);
        break;
      }
      launch(due[idx++]);
    }
    const head = inflight.shift();
    if (!head) break;
    const r = await head.p;
    // Hard processing deadline: results not yet processed are deferred (source hash untouched => reprocessed next run),
    // so a slow remote DB can never push the job past the Actions timeout mid-write.
    if (Date.now() > hardDeadline) {
      nextDeferred.push(head.s.key);
      continue;
    }
    await processOne(head.s, r);
  }
  summary.sources_deferred = nextDeferred.length;

  // Watchdog: detect scheduler gaps from inside the next run (Healthchecks.io covers total outages).
  if (prevOkIso) {
    const gapMin = (now.getTime() - new Date(prevOkIso).getTime()) / 60_000;
    if (gapMin > cfg.scoring.health.watchdog_minutes) statusEvents.push(`⏱️ Scheduler gap: ${Math.round(gapMin)} min since the previous successful run (target 10). GitHub Actions may have delayed or skipped runs.`);
  }

  const failRatio = summary.sources_due ? summary.sources_failed / summary.sources_due : 0;
  summary.status = summary.sources_due > 0 && failRatio >= 0.5 ? "failed" : summary.sources_failed > 0 || nextDeferred.length ? "partial" : "ok";

  const metaStmts: InStatement[] = [setMetaStmt("last_run_started_at", nowIso), setMetaStmt("deferred_sources", JSON.stringify(nextDeferred))];
  if (summary.status !== "failed") metaStmts.push(setMetaStmt("last_run_ok_at", nowIso));
  if (!systemBaselined && summary.sources_ok > 0) {
    metaStmts.push(setMetaStmt("system_baseline_done", "1"));
    statusEvents.push(await baselineSummary(db));
  }
  if (statusEvents.length)
    await enqueue(db, { dedupeKey: `status:run:${runId}`, channel: "system-status", payload: buildStatusMessage("CareerOps system status", statusEvents) });
  await batchWrite(db, [
    ...metaStmts,
    {
      sql: `UPDATE runs SET finished_at = ?, status = ?, sources_due = ?, sources_ok = ?, sources_failed = ?, sources_not_modified = ?, sources_deferred = ?, jobs_new = ?, jobs_updated = ?, jobs_removed = ?, dups_confirmed = ?, dups_potential = ?, duration_ms = ?, notes = ? WHERE id = ?`,
      args: [new Date().toISOString(), summary.status, summary.sources_due, summary.sources_ok, summary.sources_failed, summary.sources_not_modified, summary.sources_deferred, summary.jobs_new, summary.jobs_updated, summary.jobs_removed, summary.dups_confirmed, summary.dups_potential, Date.now() - now.getTime(), JSON.stringify({ unchanged: summary.sources_unchanged, alerts_enqueued: summary.alerts_enqueued, baseline_suppressed: summary.baseline_suppressed }), runId],
    },
  ]);
  return summary;
}

/**
 * Dynamic polling tiers (deterministic). Inputs: configured priority, recent relevant hiring activity, number of open
 * relevant listings, industry relevance, reliability (failures/rate limits back off), and a per-run request budget.
 */
export function applyDynamicTiers(planned: PlannedSource[], state: Map<string, Pick<SourceRow, "consecutive_failures" | "last_new_job_at" | "relevant_listings">>, cfg: AppConfig, now: Date): void {
  const t = cfg.scoring.polling.tier_minutes;
  for (const s of planned) {
    if (s.kind !== "ats") continue;
    const st = state.get(s.key);
    let interval = s.interval;
    const recentNewDays = st?.last_new_job_at ? (now.getTime() - new Date(st.last_new_job_at).getTime()) / 864e5 : Infinity;
    const relevant = Number(st?.relevant_listings ?? 0);
    const targetIndustry = s.employer.categories.some((c) => c !== "other_tech");
    // promotion by observed hiring activity
    if (recentNewDays <= 7 && relevant >= 5) interval = Math.min(interval, t.high);
    else if (recentNewDays <= 14 || relevant >= 5) interval = Math.min(interval, t.normal);
    else if (relevant >= 1) interval = Math.min(interval, t.low);
    else if (targetIndustry && interval > t.low) interval = Math.min(interval, Math.round((t.low + t.dormant) / 2));
    // reliability back-off (also covers repeated 429s)
    const fails = Number(st?.consecutive_failures ?? 0);
    if (fails > 0) interval = Math.min(t.dormant, interval * 2 ** Math.min(fails, 4));
    s.interval = Math.max(t.high, interval);
  }
  // capacity: expected fetches per 10-minute run must stay under budget; slow down non-high tiers proportionally
  const budget = cfg.scoring.polling.max_fetches_per_run;
  let load = planned.reduce((acc, s) => acc + 10 / s.interval, 0);
  // Spare capacity: promote the boards with the most open relevant listings to 10-minute polling (up to 80% of budget).
  if (budget && load < 0.8 * budget) {
    const promotable = planned
      .filter((s) => s.kind === "ats" && s.interval > t.high && s.interval <= t.normal && Number(state.get(s.key)?.consecutive_failures ?? 0) === 0)
      .sort((a, b) => Number(state.get(b.key)?.relevant_listings ?? 0) - Number(state.get(a.key)?.relevant_listings ?? 0));
    for (const s of promotable) {
      const extra = 10 / t.high - 10 / s.interval;
      if (load + extra > 0.8 * budget || Number(state.get(s.key)?.relevant_listings ?? 0) < 3) break;
      load += extra;
      s.interval = t.high;
    }
  }
  if (budget && load > budget) {
    const factor = load / budget;
    for (const s of planned) if (s.kind === "ats" && s.interval > t.high) s.interval = Math.round(s.interval * factor);
  }
}

function rank(s: PlannedSource): number {
  if (s.kind === "feed") return 0;
  return s.employer.priority === "high" ? 1 : s.employer.priority === "normal" ? 2 : 3;
}

export function scrub(msg: string): string {
  return msg.replace(/https?:\/\/\S+/g, "[url]").slice(0, 200);
}

// ------------------------------------------------------------------------------------------------
// Source health
// ------------------------------------------------------------------------------------------------

/** Why source rows were written this process (write-budget diagnostics; aggregate counts only). */
export const sourceWriteReasons: Record<string, number> = {};

async function recordFailure(db: Db, s: PlannedSource, st: SourceRow | undefined, err: Error, now: Date, threshold: number): Promise<{ status: string; alert?: string }> {
  const fails = (st?.consecutive_failures ?? 0) + 1;
  const permanent = err instanceof HttpError && !err.retryable;
  const status = fails >= threshold ? (permanent ? "needs_review" : "broken") : "temp_unavailable";
  let alert: string | undefined;
  let alerted = st?.alerted_status ?? null;
  if (s.important && (status === "broken" || status === "needs_review") && alerted !== "down") {
    alert = `🔴 Source down: ${s.name} — ${fails} consecutive failures (${scrub(err.message)}). Listings are NOT marked closed while a source fails.`;
    alerted = "down";
  }
  await db.execute({
    sql: `INSERT INTO sources (key, kind, name, status, last_attempt_at, last_failure_at, consecutive_failures, last_error, alerted_status, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET status = excluded.status, last_attempt_at = excluded.last_attempt_at, last_failure_at = excluded.last_failure_at,
            consecutive_failures = excluded.consecutive_failures, last_error = excluded.last_error, alerted_status = excluded.alerted_status, updated_at = excluded.updated_at`,
    args: [s.key, s.kind, s.name, status, now.toISOString(), now.toISOString(), fails, scrub(err.message), alerted, now.toISOString()],
  });
  return { status, alert };
}

async function recordSuccess(db: Db, s: PlannedSource, st: SourceRow | undefined, r: AdapterResult, now: Date, info: { changed: boolean; newJobs: number; relevant?: number; keepHash?: boolean }): Promise<{ status: string; alert?: string }> {
  const nowIso = now.toISOString();
  const lastChange = info.changed ? nowIso : st?.last_data_change_at ?? null;
  let status = info.newJobs > 0 ? "healthy" : "healthy_no_new";
  if (s.kind === "feed" && lastChange && now.getTime() - new Date(lastChange).getTime() > s.feed.stale_after_hours * 3600_000) status = "stale";
  let alert: string | undefined;
  let alerted = st?.alerted_status ?? null;
  if (s.important && status === "stale" && alerted !== "stale") {
    alert = `🟠 Upstream stale: ${s.name} has not changed in over ${s.kind === "feed" ? s.feed.stale_after_hours : "?"} h (fetches succeed, data not updating).`;
    alerted = "stale";
  } else if (alerted && status !== "stale") {
    if (s.important) alert = `🟢 Recovered: ${s.name}.`;
    alerted = null;
  }
  // Write-minimization: skip the write when nothing material changed and the heartbeat is recent.
  // Heartbeat: feeds hourly (staleness monitoring); ATS boards every 6 h (thousands of boards; keeps Turso writes low).
  // ATS heartbeat 20 h keeps "monitored in the last 24 h" accurate while costing ~1 write per board per day.
  const heartbeatMin = s.kind === "feed" ? 55 : 1200;
  const heartbeatDue = !st?.updated_at || now.getTime() - new Date(st.updated_at).getTime() > heartbeatMin * 60_000;
  // A new ETag alone is not material: storing it only saves bandwidth (a 200 instead of a 304), never correctness.
  const material = !st || info.changed || st.status !== status || st.consecutive_failures > 0 || alerted !== (st.alerted_status ?? null);
  if (!material && !heartbeatDue) return { status, alert };
  const reason = !st ? "new" : info.changed ? "changed" : st.status !== status ? "status" : st.consecutive_failures > 0 ? "recovered" : alerted !== (st.alerted_status ?? null) ? "alert" : "heartbeat";
  sourceWriteReasons[reason] = (sourceWriteReasons[reason] ?? 0) + 1;
  await db.execute({
    sql: `INSERT INTO sources (key, kind, name, status, last_attempt_at, last_success_at, consecutive_failures, last_error, last_data_change_at, last_new_job_at, etag, last_modified, content_hash,
            total_listings, relevant_listings, unique_companies, new_listings_total, baseline_done, alerted_status, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
          ON CONFLICT(key) DO UPDATE SET status = excluded.status, last_attempt_at = excluded.last_attempt_at, last_success_at = excluded.last_success_at,
            consecutive_failures = 0, last_error = NULL, last_data_change_at = excluded.last_data_change_at,
            last_new_job_at = COALESCE(excluded.last_new_job_at, sources.last_new_job_at),
            etag = COALESCE(excluded.etag, sources.etag), last_modified = COALESCE(excluded.last_modified, sources.last_modified),
            content_hash = COALESCE(excluded.content_hash, sources.content_hash),
            total_listings = COALESCE(excluded.total_listings, sources.total_listings), relevant_listings = COALESCE(excluded.relevant_listings, sources.relevant_listings),
            unique_companies = COALESCE(excluded.unique_companies, sources.unique_companies),
            new_listings_total = sources.new_listings_total + excluded.new_listings_total, baseline_done = 1,
            alerted_status = excluded.alerted_status, updated_at = excluded.updated_at`,
    args: [
      s.key, s.kind, s.name, status, nowIso, nowIso, lastChange, info.newJobs > 0 && st?.baseline_done ? nowIso : null, // baseline jobs are not "new hiring activity"
      n(r.etag), n(r.last_modified), info.keepHash || r.stats.not_modified ? null : n(r.content_hash),
      r.stats.not_modified ? null : r.stats.total_listings, info.relevant ?? null, r.stats.not_modified ? null : r.stats.unique_companies, info.newJobs, alerted, nowIso,
    ],
  });
  return { status, alert };
}

// ------------------------------------------------------------------------------------------------
// Incremental processing of one source payload
// ------------------------------------------------------------------------------------------------

interface ProcessResult {
  relevant: number;
  newJobs: number;
  updated: number;
  removed: number;
  dupsConfirmed: number;
  dupsPotential: number;
  alerts: number;
  baselineSuppressed: number;
  incomplete: boolean;
}

/** Hash of the relevant (candidate) jobs in a payload, order-independent. */
export function relevantHash(r: AdapterResult): string {
  return "r1:" + shortHash(r.jobs.filter(isCandidate).map((j) => `${j.source_job_id}=${rawHash(j)}`).sort().join("\n"), 16);
}

function rawHash(j: NormalizedJob): string {
  return shortHash([j.title, j.locations.join(";"), j.url, j.employer_updated_at ?? "", j.compensation?.text ?? "", j.compensation?.min ?? "", j.compensation?.max ?? "", j.description ? sha256(j.description) : "", j.active].join("|"), 16);
}

export function jobIdFor(job: NormalizedJob): string {
  return "J" + shortHash(job.ats_key ?? `${job.source_key}:${job.source_job_id}`, 10);
}

async function processSource(
  db: Db, cfg: AppConfig, s: PlannedSource, st: SourceRow | undefined, r: AdapterResult, now: Date, index: RunIndex, systemBaselined: boolean,
  budget: { detail: number; shortlinks: number },
): Promise<ProcessResult> {
  const nowIso = now.toISOString();
  const res: ProcessResult = { relevant: 0, newJobs: 0, updated: 0, removed: 0, dupsConfirmed: 0, dupsPotential: 0, alerts: 0, baselineSuppressed: 0, incomplete: false };
  const sourceBaselined = !!st?.baseline_done;
  const allIds = new Set(r.jobs.map((x) => x.source_job_id));
  const candidates = r.jobs.filter(isCandidate);
  res.relevant = candidates.length;

  const existing = new Map<string, { job_id: string; raw_hash: string; removed_at: string | null }>();
  for (const row of (await db.execute({ sql: `SELECT source_job_id, job_id, raw_hash, removed_at FROM job_sources WHERE source_key = ?`, args: [s.key] })).rows)
    existing.set(String(row.source_job_id), { job_id: String(row.job_id), raw_hash: String(row.raw_hash ?? ""), removed_at: row.removed_at ? String(row.removed_at) : null });

  const writes: InStatement[] = [];
  const toAlert: { jobId: string; kind: "new" | "reopened" }[] = [];

  for (const job of candidates) {
    const prev = existing.get(job.source_job_id);
    const h = rawHash(job);
    if (prev) {
      if (prev.removed_at) {
        writes.push({ sql: `UPDATE job_sources SET removed_at = NULL, last_seen_at = ?, raw_hash = ? WHERE source_key = ? AND source_job_id = ?`, args: [nowIso, h, s.key, job.source_job_id] });
        const jr = (await db.execute({ sql: `SELECT status, priority FROM jobs WHERE id = ?`, args: [prev.job_id] })).rows[0];
        if (jr && jr.status !== "open") {
          writes.push({ sql: `UPDATE jobs SET status = 'open', closed_at = NULL, reopened_count = reopened_count + 1, last_seen_at = ?, updated_at = ? WHERE id = ?`, args: [nowIso, nowIso, prev.job_id] });
          if (jr.priority === "P0" || jr.priority === "P1") toAlert.push({ jobId: prev.job_id, kind: "reopened" });
        }
        res.updated++;
      } else if (prev.raw_hash !== h) {
        writes.push({ sql: `UPDATE job_sources SET raw_hash = ?, last_seen_at = ?, url = ? WHERE source_key = ? AND source_job_id = ?`, args: [h, nowIso, job.url, s.key, job.source_job_id] });
        writes.push(...(await updateJobFields(db, cfg, prev.job_id, job, now)));
        res.updated++;
      }
      continue;
    }

    // ---- new occurrence in this source ----
    if (job.url && isShortlinkHost(safeHost(job.url))) {
      if (budget.shortlinks <= 0) {
        res.incomplete = true; // keep source hash unchanged so the rest are processed next run
        continue;
      }
      budget.shortlinks--;
      const resolved = await resolveShortlink(job.url);
      if (resolved) {
        job.upstream_hints = { ...(job.upstream_hints ?? {}), shortlink: job.url };
        job.url = resolved;
        job.ats_key = job.ats_key ?? atsKeyFrom(resolved);
      }
    }
    // Always derive the verified requisition identity from the URL when the adapter did not (distinct ids are never merged).
    job.ats_key = job.ats_key ?? atsKeyFrom(job.url);
    const canonical = canonicalUrl(job.url);
    const m = await findMatch(db, job, canonical, now, index);
    if (m.cls === "confirmed_duplicate" && m.jobId) {
      res.dupsConfirmed++;
      writes.push(sourceRowStmt(s.key, job, m.jobId, h, nowIso));
      if (job.official) writes.push(...(await updateJobFields(db, cfg, m.jobId, job, now, true)));
      continue;
    }

    // Enrich from the official employer source when only a feed listed it (best effort, bounded).
    if (!job.description && budget.detail > 0) {
      const enriched = await enrichFromOfficial(job);
      if (enriched) budget.detail--;
    }

    const id = jobIdFor(job);
    const a = assess({ ...job, id }, { profile: cfg.profile.profile, scoring: cfg.scoring, classification: cfg.classification, now });
    const dupClass = m.cls === "potential_duplicate" ? "potential_duplicate" : m.cls === "reposted" ? "reposted" : "unique";
    if (dupClass === "potential_duplicate") res.dupsPotential++;
    writes.push({
      sql: `INSERT OR IGNORE INTO jobs (id, ats_key, canonical_url, url, company, company_norm, title, title_norm, locations, location_class, remote_type, employment_type, department,
              requisition_id, category, tags, description, description_source, compensation, deadline, employer_posted_at, employer_updated_at, upstream_published_at,
              first_seen_at, last_seen_at, last_verified_at, status, dup_class, dup_of, official, content_hash, baseline, eligibility, score, priority, assessment, upstream_hints, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id, n(job.ats_key), n(canonical), job.url, job.company, normCompany(job.company), job.title, normTitle(job.title), j(job.locations), a.location_class, job.remote_type,
        n(job.employment_type), n(job.department), n(job.requisition_id), a.category, j(a.tags), n(job.description), job.description ? (job.official ? "official" : s.key) : null,
        j(job.compensation), null, n(job.employer_posted_at), n(job.employer_updated_at), n(job.upstream_published_at), nowIso, nowIso, nowIso,
        dupClass, m.cls === "potential_duplicate" || m.cls === "reposted" || m.cls === "separate_requisition" ? n(m.jobId) : null, job.official ? 1 : 0, h,
        0, a.eligibility, a.score, a.priority, j(a), j(job.upstream_hints), nowIso, nowIso,
      ],
    });
    writes.push(sourceRowStmt(s.key, job, id, h, nowIso));
    index.add(id, job.ats_key, canonical, normCompany(job.company), normTitle(job.title), job.locations, nowIso);
    res.newJobs++;

    let decision = alertDecision(cfg, a, job, now, systemBaselined, sourceBaselined);
    // A potential duplicate (fuzzy match only) is stored as its own job and never merged. It gets its own alert
    // only if the similar listing was NOT already alerted — so you see the opportunity once, and nothing is lost.
    if (decision === "alert" && dupClass === "potential_duplicate" && m.jobId) {
      const alreadyAlerted = toAlert.some((t) => t.jobId === m.jobId) || (await db.execute({ sql: `SELECT 1 FROM notifications WHERE job_id = ? LIMIT 1`, args: [m.jobId] })).rows.length > 0;
      if (alreadyAlerted) decision = "no";
    }
    if (decision === "alert") toAlert.push({ jobId: id, kind: "new" });
    else if (decision === "baseline") {
      res.baselineSuppressed++;
      writes.push({ sql: `UPDATE jobs SET baseline = 1 WHERE id = ?`, args: [id] });
    }
  }

  // ---- removals: only ids absent from the FULL successful payload (not merely filtered out) ----
  const touched = new Set<string>();
  for (const [sid, prev] of existing) {
    if (prev.removed_at || allIds.has(sid)) continue;
    writes.push({ sql: `UPDATE job_sources SET removed_at = ? WHERE source_key = ? AND source_job_id = ?`, args: [nowIso, s.key, sid] });
    touched.add(prev.job_id);
    res.removed++;
  }
  await batchWrite(db, writes);

  // Lifecycle: close only when no source still lists the job; official removal => closed, feed-only removal => removed_upstream.
  const lifecycle: InStatement[] = [];
  for (const jobId of touched) {
    const rows = (await db.execute({ sql: `SELECT source_key, removed_at FROM job_sources WHERE job_id = ?`, args: [jobId] })).rows;
    if (rows.some((x) => !x.removed_at)) continue;
    const officialGone = rows.some((x) => String(x.source_key).includes(":")); // ATS source keys are `${ats}:${token}`
    lifecycle.push({ sql: `UPDATE jobs SET status = ?, closed_at = ?, updated_at = ? WHERE id = ? AND status = 'open'`, args: [officialGone ? "closed" : "removed_upstream", nowIso, nowIso, jobId] });
  }
  await batchWrite(db, lifecycle);

  for (const t of toAlert) if (await enqueueJobAlert(db, cfg, t.jobId, t.kind)) res.alerts++;
  return res;
}

function safeHost(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return "";
  }
}

function atsKeyFrom(url: string): string | undefined {
  const r = parseAtsUrl(url);
  return r?.jobId ? `${r.ats}:${r.token.toLowerCase()}:${r.jobId}` : undefined;
}

function sourceRowStmt(sourceKey: string, job: NormalizedJob, jobId: string, h: string, nowIso: string): InStatement {
  return {
    sql: `INSERT INTO job_sources (source_key, source_job_id, job_id, url, raw_hash, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(source_key, source_job_id) DO UPDATE SET job_id = excluded.job_id, raw_hash = excluded.raw_hash, last_seen_at = excluded.last_seen_at, removed_at = NULL`,
    args: [sourceKey, job.source_job_id, jobId, job.url, h, nowIso, nowIso],
  };
}

/** Merge updated data into an existing job. Official employer data wins; feeds only fill gaps. */
async function updateJobFields(db: Db, cfg: AppConfig, jobId: string, job: NormalizedJob, now: Date, isNewLink = false): Promise<InStatement[]> {
  const row = (await db.execute({ sql: `SELECT * FROM jobs WHERE id = ?`, args: [jobId] })).rows[0];
  if (!row) return [];
  const nowIso = now.toISOString();
  const official = job.official;
  const existingOfficial = Number(row.official) === 1;
  if (!official && existingOfficial) {
    // feed data never overwrites official data; only fill missing fields
    return [{ sql: `UPDATE jobs SET description = COALESCE(description, ?), compensation = COALESCE(compensation, ?), last_seen_at = ?, updated_at = ? WHERE id = ?`, args: [n(job.description), j(job.compensation), nowIso, nowIso, jobId] }];
  }
  const merged: NormalizedJob = {
    ...job,
    description: job.description ?? (row.description ? String(row.description) : undefined),
    compensation: job.compensation ?? (row.compensation ? JSON.parse(String(row.compensation)) : undefined),
    employer_posted_at: job.employer_posted_at ?? (row.employer_posted_at ? String(row.employer_posted_at) : undefined),
  };
  const a = assess({ ...merged, id: jobId }, { profile: cfg.profile.profile, scoring: cfg.scoring, classification: cfg.classification, now });
  // Keep the original first_seen / alert state; record updates.
  return [
    {
      sql: `UPDATE jobs SET title = ?, title_norm = ?, url = ?, locations = ?, location_class = ?, remote_type = ?, employment_type = COALESCE(?, employment_type),
              description = ?, description_source = CASE WHEN ? IS NOT NULL THEN ? ELSE description_source END, compensation = ?, employer_posted_at = COALESCE(employer_posted_at, ?),
              employer_updated_at = COALESCE(?, employer_updated_at), official = MAX(official, ?), ats_key = COALESCE(ats_key, ?),
              category = ?, tags = ?, eligibility = ?, score = ?, priority = ?, assessment = ?, last_seen_at = ?, last_verified_at = ?, updated_at = ? WHERE id = ?`,
      args: [
        job.title, normTitle(job.title), official || !existingOfficial ? job.url : String(row.url), j(job.locations), a.location_class, job.remote_type, n(job.employment_type),
        n(merged.description), n(job.description), official ? "official" : job.source_key, j(merged.compensation), n(job.employer_posted_at), n(job.employer_updated_at), official ? 1 : 0, n(job.ats_key),
        a.category, j(a.tags), a.eligibility, a.score, a.priority, j(a), nowIso, nowIso, nowIso, jobId,
      ],
    },
    ...(isNewLink ? [] : []),
  ];
}

async function enrichFromOfficial(job: NormalizedJob): Promise<boolean> {
  const ref = parseAtsUrl(job.url);
  if (!ref?.jobId) return false;
  try {
    if (ref.ats === "greenhouse") {
      const d = await fetchGreenhouseDetail(ref.token, ref.jobId);
      if (d.description) {
        job.description = d.description;
        job.compensation = job.compensation ?? d.compensation;
        return true;
      }
    } else if (ref.ats === "lever") {
      const { data } = await fetchJson<Parameters<typeof mapLever>[1]>(`https://api.lever.co/v0/postings/${encodeURIComponent(ref.token)}/${encodeURIComponent(ref.jobId)}`, { timeoutMs: 20_000, retries: 1, maxBytes: 3_000_000 });
      const mapped = data ? mapLever({ name: job.company, ats: "lever", token: ref.token, categories: ["other_tech"], priority: "normal", tags: [] }, data) : undefined;
      if (mapped?.description) {
        job.description = mapped.description;
        job.compensation = job.compensation ?? mapped.compensation;
        job.employer_posted_at = job.employer_posted_at ?? mapped.employer_posted_at;
        return true;
      }
    }
  } catch {
    /* enrichment is optional */
  }
  return false;
}

// ------------------------------------------------------------------------------------------------
// Alerting
// ------------------------------------------------------------------------------------------------

export function alertDecision(cfg: AppConfig, a: Assessment, job: NormalizedJob, now: Date, systemBaselined: boolean, sourceBaselined: boolean): "alert" | "baseline" | "no" {
  const al = cfg.scoring.alerts;
  const bl = cfg.scoring.baseline;
  if (!al.priorities.includes(a.priority as never)) return systemBaselined && sourceBaselined ? "no" : "baseline";
  const posted = job.employer_posted_at ? new Date(job.employer_posted_at) : undefined;
  const ageH = posted ? (now.getTime() - posted.getTime()) / 3600_000 : undefined;
  if (ageH !== undefined && ageH > al.max_posted_age_days * 24) return sourceBaselined && systemBaselined ? "no" : "baseline";
  if (!systemBaselined) {
    return bl.first_run_priorities.includes(a.priority as never) && ageH !== undefined && ageH <= bl.first_run_recent_hours ? "alert" : "baseline";
  }
  if (!sourceBaselined) {
    return ageH !== undefined && ageH <= bl.new_source_alert_window_days * 24 ? "alert" : "baseline";
  }
  return "alert";
}

const CHANNEL: Record<string, string> = { big_tech: "big-tech", fintech: "fintech", healthtech: "healthtech", startups: "startups", other_tech: "other-tech" };

export async function loadJobForAlert(db: Db, jobId: string): Promise<JobForAlert | undefined> {
  const row = (await db.execute({ sql: `SELECT * FROM jobs WHERE id = ?`, args: [jobId] })).rows[0];
  if (!row) return undefined;
  const srcs = (await db.execute({ sql: `SELECT source_key FROM job_sources WHERE job_id = ?`, args: [jobId] })).rows.map((r) => String(r.source_key));
  const a = JSON.parse(String(row.assessment)) as Assessment;
  let dupNote: string | undefined;
  if (row.dup_of && row.dup_class === "potential_duplicate") {
    const o = (await db.execute({ sql: `SELECT company, title FROM jobs WHERE id = ?`, args: [String(row.dup_of)] })).rows[0];
    if (o) dupNote = `Possibly the same role as ${row.dup_of} (${o.company} — ${o.title}); kept separate because no shared verified job ID.`;
  }
  const url = String(row.url);
  return {
    id: jobId,
    company: String(row.company),
    title: String(row.title),
    url,
    locations: JSON.parse(String(row.locations)) as string[],
    remote_type: String(row.remote_type ?? "unknown"),
    employment_type: row.employment_type ? String(row.employment_type) : undefined,
    description: row.description ? String(row.description) : undefined,
    description_source: row.description_source ? String(row.description_source) : undefined,
    compensation: row.compensation ? JSON.parse(String(row.compensation)) : undefined,
    deadline: row.deadline ? String(row.deadline) : undefined,
    employer_posted_at: row.employer_posted_at ? String(row.employer_posted_at) : undefined,
    upstream_published_at: row.upstream_published_at ? String(row.upstream_published_at) : undefined,
    first_seen_at: String(row.first_seen_at),
    sources: srcs.map((k) => ({ name: k, attribution: SOURCE_ATTRIBUTION.get(k) })),
    dup_class: String(row.dup_class),
    dup_note: dupNote,
    assessment: a,
    official_url: !isAggregatorRedirect(url) && (Number(row.official) === 1 || !!parseAtsUrl(url) || !isShortlinkHost(safeHost(url))),
  };
}

/** Filled by the CLI from sources.yaml so alerts carry required attribution. */
export const SOURCE_ATTRIBUTION = new Map<string, string>();

export async function enqueueJobAlert(db: Db, cfg: AppConfig, jobId: string, kind: "new" | "reopened"): Promise<boolean> {
  const job = await loadJobForAlert(db, jobId);
  if (!job) return false;
  const a = job.assessment;
  const al = cfg.scoring.alerts;
  const individual = isIndividualAlert(a, cfg);
  const channel = individual ? "priority-jobs" : CHANNEL[a.category] ?? "other-tech";
  const muted = al.muted_channels.includes(channel);
  // Individual alerts: P0, or P1 with an explicit early-career signal. Everything else that qualifies is delivered once,
  // as a line in an hourly per-category digest (still exactly one notification per job).
  return enqueue(db, {
    dedupeKey: `job:${jobId}:${kind}${kind === "reopened" ? ":" + new Date().toISOString().slice(0, 10) : ""}`,
    jobId,
    channel,
    payload: individual ? buildJobAlert(job, kind) : { digest: digestLine(job) },
    suppressed: muted,
    status: individual ? "pending" : "digest",
  });
}

export function isIndividualAlert(a: Assessment, cfg: AppConfig): boolean {
  const al = cfg.scoring.alerts;
  if (a.is_internship) return false; // internships are routed to digests / the opportunities summary
  if (!al.individual_priorities.includes(a.priority as never)) return false;
  if (!al.require_entry_signal_for.includes(a.priority as never)) return true;
  return a.seniority === "entry" || (a.experience.min_years !== undefined && a.experience.min_years <= 1 && a.experience.required !== false);
}

export function digestLine(job: JobForAlert): string {
  const a = job.assessment;
  const loc = job.locations.slice(0, 2).join("; ") || "location not stated";
  const posted = job.employer_posted_at ? job.employer_posted_at.slice(0, 10) : "date n/a";
  const title = safeText(`${job.company} — ${job.title}`, 140);
  const link = /^https:\/\//.test(job.url) ? `[${title}](${job.url})` : title;
  return `• **${a.priority}** ${link} · ${safeText(loc, 60)} · ${a.eligibility.replace("_", " ")} · posted ${posted} · \`${job.id}\``;
}

async function baselineSummary(db: Db): Promise<string> {
  const counts = (await db.execute(`SELECT priority, COUNT(*) c FROM jobs WHERE status = 'open' GROUP BY priority`)).rows.map((r) => `${r.priority}: ${r.c}`).join(" · ");
  const top = (await db.execute(`SELECT id, company, title, priority, score FROM jobs WHERE status = 'open' AND priority IN ('P0','P1') ORDER BY score DESC, first_seen_at DESC LIMIT 10`)).rows;
  const lines = top.map((r) => `${r.priority} ${r.score} · ${r.company} — ${r.title} (${r.id})`);
  log.info("baseline_complete", { counts });
  return [`📋 Baseline established (existing listings stored without individual alerts). ${counts}`, "Top existing matches:", ...lines, "Browse all: `npm run export` (CSV + searchable HTML, local only)."].join("\n");
}

/**
 * After a scheduler gap, individual alerts still undelivered after `hours` are no longer urgent: fold them into the
 * category digest instead of flooding #priority-jobs late. Each job is still notified exactly once.
 */
export async function demoteLateAlerts(db: Db, cfg: AppConfig, now = new Date(), hours = cfg.scoring.alerts.late_alert_hours): Promise<number> {
  const before = new Date(now.getTime() - hours * 3600_000).toISOString();
  const rows = (await db.execute({ sql: `SELECT id, job_id FROM notifications WHERE status = 'pending' AND job_id IS NOT NULL AND created_at < ?`, args: [before] })).rows;
  let n = 0;
  for (const r of rows) {
    const job = await loadJobForAlert(db, String(r.job_id));
    if (!job) continue;
    const channel = CHANNEL[job.assessment.category] ?? "other-tech";
    await db.execute({ sql: `UPDATE notifications SET status = 'digest', channel = ?, payload = ? WHERE id = ? AND status = 'pending'`, args: [channel, JSON.stringify({ digest: `${digestLine(job)} · _late (queued ${String(job.first_seen_at).slice(0, 10)})_` }), r.id] });
    n++;
  }

  return n;
}
