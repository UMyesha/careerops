import type { AppConfig } from "../config/load.js";
import { batchWrite, getMeta, j, setMetaStmt, type Db } from "../db/client.js";
import { assess } from "./assess.js";
import { normCompany, sha256 } from "./text.js";
import type { Assessment, NormalizedJob } from "./types.js";
import { enqueueJobAlert } from "./pipeline.js";
import { log } from "./log.js";

/**
 * Bump when deterministic rules change in code (roles, eligibility, scoring logic), so stored jobs are re-assessed
 * on the next poll even though no config file changed.
 */
export const ASSESS_RULES_VERSION = "2026-12-17.2";

/** Fingerprint of everything that influences an assessment. */
export function assessFingerprint(cfg: AppConfig): string {
  return sha256(JSON.stringify([ASSESS_RULES_VERSION, cfg.profile.profile, cfg.scoring, cfg.classification])).slice(0, 16);
}

export interface RescoreResult {
  scanned: number;
  changed: number;
  promoted: number;
  demoted: number;
  upgrade_alerts: number;
  ms: number;
}

export interface RescoreOptions {
  now?: Date;
  /** Enqueue a single alert for jobs that newly qualify and were never notified (default true). */
  notifyUpgrades?: boolean;
  /** Only jobs posted (or first seen, if no posting date) within this many days get upgrade alerts. */
  upgradeWindowDays?: number;
  maxUpgradeAlerts?: number;
  pageSize?: number;
}

const RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3, Excluded: 4 };

/**
 * Re-assess all open jobs with the current profile/config/rules. Writes only rows whose result changed.
 * Never re-alerts: upgrade alerts are limited to jobs with no notification row at all, and use the same
 * `job:<id>:new` dedupe key as normal alerts, so a job is notified at most once over its lifetime.
 */
export async function rescoreOpenJobs(db: Db, cfg: AppConfig, opts: RescoreOptions = {}): Promise<RescoreResult> {
  const t0 = Date.now();
  const now = opts.now ?? new Date();
  const notify = opts.notifyUpgrades ?? true;
  const windowMs = (opts.upgradeWindowDays ?? 7) * 864e5;
  const maxUp = opts.maxUpgradeAlerts ?? 25;
  const pageSize = opts.pageSize ?? 1000;

  // Employer hints that were attached at ingest time and are not stored on the job row.
  const hints = new Map<string, { categories?: string[]; priority?: string; tags?: string[] }>();
  for (const r of (await db.execute(`SELECT name_norm, categories, priority, tags FROM employers WHERE status IN ('active','empty')`)).rows) {
    hints.set(String(r.name_norm), { categories: safeJson(r.categories), priority: r.priority ? String(r.priority) : undefined, tags: safeJson(r.tags) });
  }
  for (const e of cfg.employers) hints.set(normCompany(e.name), { categories: e.categories, priority: e.priority, tags: e.tags });

  const res: RescoreResult = { scanned: 0, changed: 0, promoted: 0, demoted: 0, upgrade_alerts: 0, ms: 0 };
  const upgrades: string[] = [];
  let lastId = "";
  for (;;) {
    const rows = (
      await db.execute({
        sql: `SELECT j.id, j.company, j.title, j.description, j.locations, j.remote_type, j.employer_posted_at, j.upstream_hints,
                     j.priority, j.score, j.eligibility, j.assessment, j.first_seen_at, j.notified_at,
                     (SELECT COUNT(*) FROM notifications n WHERE n.job_id = j.id) AS notes
              FROM jobs j WHERE j.status = 'open' AND j.id > ? ORDER BY j.id LIMIT ?`,
        args: [lastId, pageSize],
      })
    ).rows;
    if (!rows.length) break;
    lastId = String(rows[rows.length - 1].id);
    const writes = [];
    for (const r of rows) {
      res.scanned++;
      const prev = safeJson<Assessment>(r.assessment);
      const h = hints.get(normCompany(String(r.company)));
      const job: NormalizedJob & { id: string } = {
        id: String(r.id),
        source_key: "rescore",
        source_job_id: String(r.id),
        company: String(r.company),
        title: String(r.title),
        url: "",
        locations: safeJson<string[]>(r.locations) ?? [],
        remote_type: (r.remote_type ? String(r.remote_type) : "unknown") as NormalizedJob["remote_type"],
        description: r.description ? String(r.description) : undefined,
        employer_posted_at: r.employer_posted_at ? String(r.employer_posted_at) : undefined,
        upstream_hints: safeJson(r.upstream_hints) ?? undefined,
        employer_categories: (h?.categories ?? (prev?.category ? [prev.category] : undefined)) as NormalizedJob["employer_categories"],
        employer_priority: h?.priority as NormalizedJob["employer_priority"],
        employer_tags: h?.tags,
        official: false,
        active: true,
      };
      const a = assess(job, { profile: cfg.profile.profile, scoring: cfg.scoring, classification: cfg.classification, now });
      if (a.priority === r.priority && a.score === Number(r.score) && a.eligibility === r.eligibility && j(a) === String(r.assessment)) continue;
      res.changed++;
      const before = RANK[String(r.priority)] ?? 4;
      const after = RANK[a.priority] ?? 4;
      if (after < before) res.promoted++;
      else if (after > before) res.demoted++;
      writes.push({
        sql: `UPDATE jobs SET category = ?, tags = ?, location_class = ?, eligibility = ?, score = ?, priority = ?, assessment = ? WHERE id = ?`,
        args: [a.category, j(a.tags), a.location_class, a.eligibility, a.score, a.priority, j(a), job.id],
      });
      const qualifies = cfg.scoring.alerts.priorities.includes(a.priority as never);
      const ref = job.employer_posted_at ?? String(r.first_seen_at);
      const recent = now.getTime() - new Date(ref).getTime() <= windowMs;
      if (notify && after < before && qualifies && recent && !r.notified_at && Number(r.notes) === 0) upgrades.push(job.id);
    }
    if (writes.length) await batchWrite(db, writes, 200);
  }
  for (const id of upgrades.slice(0, maxUp)) if (await enqueueJobAlert(db, cfg, id, "new")) res.upgrade_alerts++;
  res.ms = Date.now() - t0;
  log.info("rescore_complete", { ...res, upgrades_over_cap: Math.max(0, upgrades.length - maxUp) });
  return res;
}

/** Re-assess only when the fingerprint changed since the last rescore (or never ran). */
export async function rescoreIfChanged(db: Db, cfg: AppConfig, opts: RescoreOptions = {}): Promise<RescoreResult | undefined> {
  const fp = assessFingerprint(cfg);
  const prev = await getMeta(db, "assess_fingerprint");
  if (prev === fp) return undefined;
  const res = await rescoreOpenJobs(db, cfg, opts);
  await db.execute(setMetaStmt("assess_fingerprint", fp));
  return res;
}

function safeJson<T = unknown>(v: unknown): T | undefined {
  if (v === null || v === undefined) return undefined;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return undefined;
  }
}
