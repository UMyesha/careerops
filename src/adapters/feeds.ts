import { parse as parseCsv } from "csv-parse/sync";
import type { SourceConfig } from "../config/schemas.js";
import { fetchJson, httpFetch, HttpError } from "../core/http.js";
import { detectRemoteType } from "../core/location.js";
import { htmlToText, sha256, toIso } from "../core/text.js";
import type { AdapterResult, Compensation, NormalizedJob } from "../core/types.js";
import { atsKeyFromUrl, isAggregatorRedirect, isDisplayableUrl } from "../core/url.js";

const RELAYED_SCRAPE = /jobspy|indeed|linkedin|glassdoor|ziprecruiter|google jobs/i;

/**
 * Layer A adapters: aggregated upstream feeds. Every adapter validates shape defensively:
 * malformed rows are skipped (counted), a wholly malformed payload throws (source marked broken).
 */

export interface FeedContext {
  etag?: string;
  lastModified?: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

function finish(source: SourceConfig, jobs: NormalizedJob[], raw: string, total: number, bytes: number, etag?: string, lastModified?: string): AdapterResult {
  return {
    jobs,
    stats: { total_listings: total, unique_companies: new Set(jobs.map((j) => j.company.toLowerCase())).size, bytes, not_modified: false },
    etag,
    last_modified: lastModified,
    content_hash: sha256(raw),
  };
}

function notModified(): AdapterResult {
  return { jobs: [], stats: { total_listings: 0, unique_companies: 0, bytes: 0, not_modified: true }, content_hash: "" };
}

// ---------- Simplify-style listings.json (vanshb03 and compatible) ----------
export function parseSimplifyStyle(source: SourceConfig, text: string): NormalizedJob[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError("invalid JSON", null, false);
  }
  if (!Array.isArray(data)) throw new HttpError("schema drift: expected array", null, false);
  const out: NormalizedJob[] = [];
  for (const r of data as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const id = str(r.id);
    const url = str(r.url);
    const company = str(r.company_name);
    const title = str(r.title);
    if (!id || !company || !title || !isDisplayableUrl(url)) continue;
    const active = r.active !== false && r.is_visible !== false;
    const locations = Array.isArray(r.locations) ? (r.locations as unknown[]).map(str).filter(Boolean) : [];
    out.push({
      source_key: source.key,
      source_job_id: id,
      ats_key: atsKeyFromUrl(url),
      company,
      title,
      locations,
      remote_type: detectRemoteType(locations.join(" ")),
      url,
      // In Simplify-style feeds date_posted is when the listing was added to the repo, not necessarily the employer's date.
      upstream_published_at: toIso(r.date_posted),
      employer_posted_at: undefined,
      upstream_hints: { sponsorship: r.sponsorship, category: r.category, degrees: r.degrees, terms: r.terms, source: r.source },
      official: false,
      active,
    });
  }
  return out;
}

// ---------- HeadcountLabs CSV ----------
export function parseHeadcountCsv(source: SourceConfig, text: string): NormalizedJob[] {
  let rows: Record<string, string>[];
  try {
    rows = parseCsv(text, { columns: true, skip_empty_lines: true, relax_column_count: true, trim: true });
  } catch {
    throw new HttpError("invalid CSV", null, false);
  }
  if (rows.length && !("job_id" in rows[0] && "apply_url" in rows[0])) throw new HttpError("schema drift: missing job_id/apply_url columns", null, false);
  const out: NormalizedJob[] = [];
  for (const r of rows) {
    const url = str(r.apply_url);
    if (!r.job_id || !r.company || !r.title || !isDisplayableUrl(url)) continue;
    const locations = str(r.locations).split(";").map((s) => s.trim()).filter(Boolean);
    const remote = str(r.remote).toLowerCase();
    out.push({
      source_key: source.key,
      source_job_id: r.job_id,
      ats_key: atsKeyFromUrl(url),
      company: r.company,
      title: r.title,
      locations,
      remote_type: remote === "true" || remote === "yes" || remote === "remote" ? "remote" : detectRemoteType(locations.join(" ")),
      url,
      // HeadcountLabs 'posted' is the employer posting date (date only).
      employer_posted_at: toIso(r.posted),
      compensation: parsePayText(str(r.pay), "HeadcountLabs (relayed employer pay)"),
      official: false,
      active: true,
    });
  }
  return out;
}

export function parsePayText(text: string, source: string): Compensation | undefined {
  if (!text) return undefined;
  const m = text.replace(/,/g, "").match(/\$?\s*(\d+(?:\.\d+)?)\s*(k)?\s*[–-]\s*\$?\s*(\d+(?:\.\d+)?)\s*(k)?\s*(?:\/\s*(yr|year|hr|hour))?/i);
  if (!m) return { kind: "official_unspecified", text, source };
  const mult = (k?: string) => (k ? 1000 : 1);
  const per = m[5]?.toLowerCase().startsWith("h") ? "hour" : "year";
  return { kind: "official_base", min: Number(m[1]) * mult(m[2] || m[4]), max: Number(m[3]) * mult(m[4] || m[2]), currency: "USD", period: per, text, source };
}

// ---------- ambicuity jobs.json ----------
export function parseAmbicuity(source: SourceConfig, text: string): NormalizedJob[] {
  let data: { jobs?: unknown };
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError("invalid JSON", null, false);
  }
  if (!data || !Array.isArray(data.jobs)) throw new HttpError("schema drift: expected {jobs: []}", null, false);
  const out: NormalizedJob[] = [];
  for (const r of data.jobs as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const id = str(r.job_id);
    const url = str(r.url);
    if (!id || !r.company || !r.title || !isDisplayableUrl(url)) continue;
    // Exclude rows that ambicuity relays from scrapers of platforms whose terms prohibit scraping (e.g. JobSpy/Indeed/LinkedIn).
    if (RELAYED_SCRAPE.test(str(r.source)) || isAggregatorRedirect(url)) continue;
    const loc = str(r.location);
    const desc = typeof r.description === "string" ? htmlToText(r.description).slice(0, 6000) : undefined;
    out.push({
      source_key: source.key,
      source_job_id: id,
      ats_key: atsKeyFromUrl(url),
      company: str(r.company),
      title: str(r.title),
      locations: loc ? loc.split(/\s*;\s*|\s*\|\s*/).filter(Boolean) : [],
      remote_type: detectRemoteType(loc),
      url,
      employer_posted_at: toIso(r.posted_at),
      upstream_published_at: toIso(r.first_seen),
      description: desc,
      compensation: typeof r.comp === "string" && r.comp ? { kind: "official_unspecified", text: r.comp, source: "ambicuity (relayed)" } : undefined,
      upstream_hints: { flags: r.flags, category: r.category, company_tier: r.company_tier },
      official: false,
      active: r.is_closed !== true,
    });
  }
  return out;
}

// ---------- Hacker News "Who is hiring?" ----------
interface HnHit { objectID: string; title: string; created_at: string }
interface HnItem { id: number; children?: { id: number; text?: string; created_at?: string; author?: string }[] }

export function parseHnComment(source: SourceConfig, c: { id: number; text?: string; created_at?: string }): NormalizedJob | undefined {
  if (!c.text) return undefined;
  const text = htmlToText(c.text);
  const first = text.split("\n")[0] ?? "";
  const parts = first.split("|").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return undefined;
  const company = parts[0].replace(/\(.*?\)/g, "").trim().slice(0, 80);
  // Job-seeker posts ("SEEKING WORK | ...") are not job listings.
  if (/^\s*seeking (work|freelanc|employment)/i.test(first) || /^seeking\b/i.test(company)) return undefined;
  const titlePart = parts.find((p, i) => i > 0 && /engineer|developer|swe|programmer|scientist|sde|full[- ]?stack|backend|frontend/i.test(p));
  if (!company || !titlePart) return undefined;
  const locPart = parts.find((p, i) => i > 0 && p !== titlePart && /remote|onsite|hybrid|,|nyc|new york|sf|usa|us\b/i.test(p)) ?? "";
  const link = c.text.match(/href="(https?:\/\/[^"]+)"/i)?.[1];
  const url = link && isDisplayableUrl(decodeHtmlUrl(link)) ? decodeHtmlUrl(link) : `https://news.ycombinator.com/item?id=${c.id}`;
  return {
    source_key: source.key,
    source_job_id: String(c.id),
    company,
    title: titlePart.slice(0, 160),
    locations: locPart ? [locPart] : [],
    remote_type: detectRemoteType(first),
    url,
    employer_posted_at: toIso(c.created_at),
    description: text.slice(0, 6000),
    official: false,
    active: true,
    upstream_hints: { hn_item: `https://news.ycombinator.com/item?id=${c.id}` },
  };
}

function decodeHtmlUrl(s: string): string {
  return s.replace(/&#x2F;/gi, "/").replace(/&amp;/g, "&");
}

// ---------- runner ----------
export async function runFeed(source: SourceConfig, ctx: FeedContext): Promise<AdapterResult> {
  if (!source.enabled || source.permission !== "permitted") throw new HttpError("source not enabled/permitted", null, false);
  if (source.kind === "hn_algolia") return runHn(source);
  const res = await httpFetch(source.url, { etag: ctx.etag, lastModified: ctx.lastModified, maxBytes: source.max_bytes, timeoutMs: 60_000 });
  if (res.notModified) return notModified();
  let jobs: NormalizedJob[];
  if (source.kind === "simplify_style") jobs = parseSimplifyStyle(source, res.text);
  else if (source.kind === "headcount_csv") jobs = parseHeadcountCsv(source, res.text);
  else if (source.kind === "ambicuity") jobs = parseAmbicuity(source, res.text);
  else throw new HttpError(`no adapter for kind ${source.kind}`, null, false);
  return finish(source, jobs.filter((j) => j.active), res.text, jobs.length, res.bytes, res.etag, res.lastModified);
}

async function runHn(source: SourceConfig): Promise<AdapterResult> {
  const { data } = await fetchJson<{ hits: HnHit[] }>(source.url, { timeoutMs: 20_000 });
  const thread = data?.hits?.find((h) => /who is hiring/i.test(h.title));
  if (!thread) throw new HttpError("schema drift: no 'Who is hiring' thread", null, false);
  const { data: item, res } = await fetchJson<HnItem>(`https://hn.algolia.com/api/v1/items/${encodeURIComponent(thread.objectID)}`, { timeoutMs: 30_000, maxBytes: source.max_bytes });
  const jobs: NormalizedJob[] = [];
  for (const c of item?.children ?? []) {
    const j = parseHnComment(source, c);
    if (j) jobs.push(j);
  }
  return finish(source, jobs, res.text, item?.children?.length ?? 0, res.bytes);
}
