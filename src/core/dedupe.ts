import type { Db } from "../db/client.js";
import { jaccard, normCompany, normTitle, tokenSet } from "./text.js";
import { canonicalUrl } from "./url.js";
import type { NormalizedJob } from "./types.js";

/**
 * Conservative cross-source matching.
 *  confirmed_duplicate  - same verified ATS identity, or same canonical URL => link as another source of the same job
 *  separate_requisition - both sides have verified ATS identities that differ => NEVER merged
 *  reposted             - same company + near-identical title, previous one closed/removed, new id => new job, labelled
 *  potential_duplicate  - fuzzy match only (company + title + location) => new job, labelled, NOT merged
 *  unique               - no match
 */
export type MatchClass = "confirmed_duplicate" | "potential_duplicate" | "separate_requisition" | "reposted" | "unique";

export interface MatchResult {
  cls: MatchClass;
  jobId?: string;
  reason?: string;
}

interface Row {
  id: string;
  ats_key: string | null;
  title_norm: string;
  locations: string;
  status: string;
  first_seen_at: string;
}

/** Jobs created earlier in the same run (not yet flushed to the DB). */
export class RunIndex {
  byAts = new Map<string, string>();
  byUrl = new Map<string, string>();
  byCompany = new Map<string, Row[]>();
  add(id: string, atsKey: string | undefined, canonical: string | undefined, companyNorm: string, titleNorm: string, locations: string[], nowIso: string) {
    if (atsKey) this.byAts.set(atsKey, id);
    if (canonical) this.byUrl.set(canonical, id);
    const list = this.byCompany.get(companyNorm) ?? [];
    list.push({ id, ats_key: atsKey ?? null, title_norm: titleNorm, locations: JSON.stringify(locations), status: "open", first_seen_at: nowIso });
    this.byCompany.set(companyNorm, list);
  }
}

export async function findMatch(db: Db, job: NormalizedJob, canonical: string | undefined, now: Date, local?: RunIndex): Promise<MatchResult> {
  if (local) {
    if (job.ats_key && local.byAts.has(job.ats_key)) return { cls: "confirmed_duplicate", jobId: local.byAts.get(job.ats_key), reason: "same ATS job id" };
    if (canonical && local.byUrl.has(canonical)) return { cls: "confirmed_duplicate", jobId: local.byUrl.get(canonical), reason: "same canonical URL" };
  }
  if (job.ats_key) {
    const r = await db.execute({ sql: `SELECT id FROM jobs WHERE ats_key = ?`, args: [job.ats_key] });
    if (r.rows[0]) return { cls: "confirmed_duplicate", jobId: String(r.rows[0].id), reason: "same ATS job id" };
  }
  if (canonical) {
    const r = await db.execute({ sql: `SELECT id, ats_key FROM jobs WHERE canonical_url = ? LIMIT 1`, args: [canonical] });
    const row = r.rows[0];
    if (row && !(job.ats_key && row.ats_key && row.ats_key !== job.ats_key)) return { cls: "confirmed_duplicate", jobId: String(row.id), reason: "same canonical URL" };
  }
  const cn = normCompany(job.company);
  const tn = normTitle(job.title);
  const since = new Date(now.getTime() - 45 * 864e5).toISOString();
  const rs = await db.execute({
    sql: `SELECT id, ats_key, title_norm, locations, status, first_seen_at FROM jobs WHERE company_norm = ? AND first_seen_at >= ? ORDER BY first_seen_at DESC LIMIT 50`,
    args: [cn, since],
  });
  const tt = tokenSet(tn);
  const myLocs = new Set(job.locations.map((l) => l.toLowerCase().split(",")[0].trim()).filter(Boolean));
  const candidates = [...(local?.byCompany.get(cn) ?? []), ...(rs.rows as unknown as Row[])];
  for (const raw of candidates) {
    const row = raw as unknown as Row;
    const sim = row.title_norm === tn ? 1 : jaccard(tt, tokenSet(row.title_norm));
    if (sim < 0.9) continue;
    const theirLocs = new Set((JSON.parse(row.locations || "[]") as string[]).map((l) => l.toLowerCase().split(",")[0].trim()).filter(Boolean));
    const locOverlap = myLocs.size === 0 || theirLocs.size === 0 || [...myLocs].some((l) => theirLocs.has(l));
    if (!locOverlap) continue;
    if (job.ats_key && row.ats_key && row.ats_key !== job.ats_key) {
      if (row.status !== "open") return { cls: "reposted", jobId: row.id, reason: "same title, new requisition after previous closed" };
      return { cls: "separate_requisition", jobId: row.id, reason: "different verified requisition ids" };
    }
    if (row.status !== "open") return { cls: "reposted", jobId: row.id, reason: "same company/title reappeared after removal" };
    return { cls: "potential_duplicate", jobId: row.id, reason: `similar title (${Math.round(sim * 100)}%) and location at same company` };
  }
  return { cls: "unique" };
}

export { canonicalUrl };
