import type { ScoringConfig } from "../config/schemas.js";
import { dbStats, getMeta, setMetaStmt, type Db } from "../db/client.js";

/**
 * Free-tier usage tracking. One meta row per calendar month (UTC) accumulates rows written and rows returned by every
 * CareerOps process (poll, opportunities, discovery, rescoring), so the projection covers all database work.
 * Counts are CareerOps' own metering (rowsAffected / rows returned), not Turso's billing numbers: compare with the
 * Turso dashboard periodically. Reads use a scan multiplier as a safety margin.
 */
export interface MonthUsage {
  writes: number;
  reads: number;
  runs: number;
}

export function monthKey(d: Date): string {
  return `usage:${d.toISOString().slice(0, 7)}`;
}

export async function getUsage(db: Db, now = new Date()): Promise<MonthUsage> {
  const raw = await getMeta(db, monthKey(now));
  try {
    const u = raw ? (JSON.parse(raw) as Partial<MonthUsage>) : {};
    return { writes: Number(u.writes ?? 0), reads: Number(u.reads ?? 0), runs: Number(u.runs ?? 0) };
  } catch {
    return { writes: 0, reads: 0, runs: 0 };
  }
}

/** Adds this process's metered usage (plus the one write this call makes). Call once, at the end of a process. */
export async function recordProcessUsage(db: Db, now = new Date(), countsAsRun = true): Promise<MonthUsage> {
  const u = await getUsage(db, now);
  const next: MonthUsage = { writes: u.writes + dbStats.rows_written + 1, reads: u.reads + dbStats.rows_returned + 1, runs: u.runs + (countsAsRun ? 1 : 0) };
  await db.execute(setMetaStmt(monthKey(now), JSON.stringify(next)));
  return next;
}

export interface BudgetDecision {
  economy: 0 | 1 | 2;
  projected_writes: number;
  projected_reads_scanned: number;
  mtd_writes: number;
  reason: string;
}

/**
 * Economy modes: 0 normal; 1 when the month's projection passes soft_fraction of a limit; 2 when month-to-date usage
 * passes hard_fraction. Projection = month-to-date + average per run so far x runs remaining at a 10-minute cadence.
 */
export function decideBudget(u: MonthUsage, cfg: ScoringConfig, now = new Date()): BudgetDecision {
  const b = cfg.budget;
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const end = Date.UTC(y, m + 1, 1);
  const runsLeft = Math.max(0, (end - now.getTime()) / 600_000);
  const avgW = u.runs >= 3 ? u.writes / u.runs : 0;
  const avgR = u.runs >= 3 ? u.reads / u.runs : 0;
  const projW = u.writes + avgW * runsLeft;
  const projR = (u.reads + avgR * runsLeft) * b.read_scan_multiplier;
  const mtdR = u.reads * b.read_scan_multiplier;
  let economy: 0 | 1 | 2 = 0;
  let reason = "within budget";
  if (u.writes >= b.hard_fraction * b.monthly_write_limit || mtdR >= b.hard_fraction * b.monthly_read_limit) {
    economy = 2;
    reason = "month-to-date usage above hard limit";
  } else if (projW >= b.soft_fraction * b.monthly_write_limit || projR >= b.soft_fraction * b.monthly_read_limit) {
    economy = 1;
    reason = "projected month usage above soft limit";
  }
  return { economy, projected_writes: Math.round(projW), projected_reads_scanned: Math.round(projR), mtd_writes: u.writes, reason };
}
