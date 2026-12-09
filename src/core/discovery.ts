import type { Category } from "../config/schemas.js";
import { fetchJson } from "./http.js";
import { normCompany } from "./text.js";
import { parseAtsUrl } from "./url.js";

/**
 * Employer discovery + validation (deterministic; no AI).
 * An employer endpoint is "validated" only when the official public ATS API returns a well-formed board
 * with at least one listing. Nothing is counted as monitored just because it appears in config.
 */

export type Ats = "greenhouse" | "lever" | "ashby" | "smartrecruiters";
export const ATS_LIST: Ats[] = ["greenhouse", "ashby", "lever", "smartrecruiters"];

export interface ProbeResult {
  ats: Ats;
  token: string;
  ok: boolean;
  jobs: number;
  companyName?: string;
  /** Short text sample (Lever/Ashby expose no org name) used to sanity-check that the board belongs to the company. */
  sample?: string;
  error?: string;
}

/** Does the probed board plausibly belong to `name`? Guards against generic tokens hitting a different company. */
export function boardMatchesName(name: string, r: ProbeResult): boolean {
  const words = name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !["inc", "the", "and", "group", "health", "capital", "technologies", "labs"].includes(w));
  const key = words[0] ?? name.toLowerCase();
  const hay = `${r.companyName ?? ""} ${r.sample ?? ""}`.toLowerCase();
  if (!hay.trim()) return false;
  return hay.includes(key) || (r.companyName ? r.companyName.toLowerCase().replace(/[^a-z0-9]/g, "").includes(name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6)) : false);
}

export async function probe(ats: Ats, token: string): Promise<ProbeResult> {
  const t = encodeURIComponent(token);
  try {
    if (ats === "greenhouse") {
      const { data } = await fetchJson<{ jobs?: { company_name?: string }[] }>(`https://boards-api.greenhouse.io/v1/boards/${t}/jobs`, { retries: 1, timeoutMs: 20_000, maxBytes: 15_000_000 });
      const n = Array.isArray(data?.jobs) ? data.jobs.length : -1;
      return { ats, token, ok: n > 0, jobs: Math.max(n, 0), companyName: data?.jobs?.[0]?.company_name };
    }
    if (ats === "lever") {
      const { data } = await fetchJson<{ descriptionPlain?: string; additionalPlain?: string }[]>(`https://api.lever.co/v0/postings/${t}?mode=json&limit=1000`, { retries: 1, timeoutMs: 30_000, maxBytes: 40_000_000 });
      const n = Array.isArray(data) ? data.length : -1;
      const sample = Array.isArray(data) ? data.slice(0, 3).map((j) => `${j.descriptionPlain ?? ""} ${j.additionalPlain ?? ""}`).join(" ").slice(0, 8000) : undefined;
      return { ats, token, ok: n > 0, jobs: Math.max(n, 0), sample };
    }
    if (ats === "ashby") {
      const { data } = await fetchJson<{ jobs?: { descriptionPlain?: string; jobUrl?: string }[] }>(`https://api.ashbyhq.com/posting-api/job-board/${t}`, { retries: 1, timeoutMs: 30_000, maxBytes: 40_000_000 });
      const n = Array.isArray(data?.jobs) ? data.jobs.length : -1;
      const sample = Array.isArray(data?.jobs) ? data.jobs.slice(0, 3).map((j) => j.descriptionPlain ?? "").join(" ").slice(0, 8000) : undefined;
      return { ats, token, ok: n > 0, jobs: Math.max(n, 0), sample };
    }
    const { data } = await fetchJson<{ content?: { company?: { name?: string } }[]; totalFound?: number }>(`https://api.smartrecruiters.com/v1/companies/${t}/postings?limit=1`, { retries: 1, timeoutMs: 20_000 });
    const n = typeof data?.totalFound === "number" ? data.totalFound : -1;
    return { ats, token, ok: n > 0, jobs: Math.max(n, 0), companyName: data?.content?.[0]?.company?.name };
  } catch (e) {
    return { ats, token, ok: false, jobs: 0, error: (e as Error).message.slice(0, 80) };
  }
}

/** Plausible board tokens for a company name. */
export function tokenVariants(name: string): string[] {
  const base = name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[.'’,()]/g, "")
    .replace(/\b(inc|llc|ltd|corp|corporation|co)\b/g, "")
    .trim();
  const words = base.split(/[^a-z0-9]+/).filter(Boolean);
  const v = new Set<string>([words.join(""), words.join("-")]);
  if (words.length > 1 && ["ai", "labs", "technologies", "health", "inc", "hq", "app", "io"].includes(words[words.length - 1])) v.add(words.slice(0, -1).join(""));
  return [...v].filter((t) => t.length >= 2);
}

/** Extract ATS board tokens from job URLs (e.g. from permitted feeds) for automatic employer discovery. */
export function boardsFromUrls(rows: { url: string; company: string }[]): Map<string, { ats: Ats; token: string; company: string; seen: number }> {
  const out = new Map<string, { ats: Ats; token: string; company: string; seen: number }>();
  for (const r of rows) {
    const ref = parseAtsUrl(r.url);
    if (!ref || ref.ats === "workday") continue;
    const key = `${ref.ats}:${ref.token.toLowerCase()}`;
    const cur = out.get(key);
    if (cur) cur.seen++;
    else out.set(key, { ats: ref.ats, token: ref.token, company: r.company, seen: 1 });
  }
  return out;
}

export const CATEGORY_CODES: Record<string, Category> = { B: "big_tech", F: "fintech", H: "healthtech", S: "startups", O: "other_tech" };

// ---------- identity verification (a 200 response alone is not validation) ----------
export function nameMatches(expected: string, actual: string): boolean {
  const a = normCompany(expected).replace(/\s+/g, "");
  const b = normCompany(actual).replace(/\s+/g, "");
  if (!a || !b) return false;
  return a === b || b.startsWith(a) || a.startsWith(b) || b.includes(a);
}

export async function verifyIdentity(e: { name: string; ats: string; token?: string }): Promise<{ ok: boolean; evidence: string }> {
  const t = encodeURIComponent(e.token ?? "");
  try {
    if (e.ats === "greenhouse") {
      const { data } = await fetchJson<{ name?: string }>(`https://boards-api.greenhouse.io/v1/boards/${t}`, { retries: 1 });
      const n = data?.name ?? "";
      return { ok: nameMatches(e.name, n), evidence: `board name "${n}"` };
    }
    if (e.ats === "smartrecruiters") {
      const { data } = await fetchJson<{ content?: { company?: { name?: string } }[] }>(`https://api.smartrecruiters.com/v1/companies/${t}/postings?limit=5`, { retries: 1 });
      const n = data?.content?.[0]?.company?.name ?? "";
      return { ok: nameMatches(e.name, n), evidence: `company "${n}"` };
    }
    const full = e.name.toLowerCase().replace(/\s+(inc|labs|health|ai)$/i, "");
    let texts: string[] = [];
    if (e.ats === "ashby") {
      const { data } = await fetchJson<{ jobs?: { descriptionPlain?: string }[] }>(`https://api.ashbyhq.com/posting-api/job-board/${t}`, { retries: 1, maxBytes: 40_000_000 });
      texts = (data?.jobs ?? []).slice(0, 10).map((j) => (j.descriptionPlain ?? "").toLowerCase());
    } else if (e.ats === "lever") {
      const { data } = await fetchJson<{ descriptionPlain?: string; additionalPlain?: string }[]>(`https://api.lever.co/v0/postings/${t}?mode=json`, { retries: 1, maxBytes: 40_000_000 });
      texts = (data ?? []).slice(0, 10).map((j) => `${j.descriptionPlain ?? ""} ${j.additionalPlain ?? ""}`.toLowerCase());
    }
    const re = new RegExp(`(^|[^a-z0-9])${full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
    const hits = texts.filter((x) => re.test(x)).length;
    const need = texts.length <= 1 ? 1 : 2;
    return { ok: hits >= need, evidence: `full name in ${hits}/${texts.length} postings` };
  } catch (err) {
    return { ok: false, evidence: `error: ${(err as Error).message.slice(0, 60)}` };
  }
}

