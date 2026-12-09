import { fetchJson, HttpError, type FetchResult } from "../core/http.js";
import { detectRemoteType } from "../core/location.js";
import { htmlToText, sha256, toIso } from "../core/text.js";
import type { AdapterResult, Compensation, NormalizedJob } from "../core/types.js";
import { isDisplayableUrl } from "../core/url.js";
import type { Category } from "../config/schemas.js";

/** Layer B: official public ATS job-board APIs. One "source" per employer board, key = `${ats}:${token}`. */

export interface EmployerRef {
  name: string;
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters";
  token: string;
  categories: Category[];
  priority: "high" | "normal" | "low" | "dormant";
  tags: string[];
}

export const sourceKeyFor = (e: { ats: string; token: string }) => `${e.ats}:${e.token.toLowerCase()}`;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

function base(e: EmployerRef): Pick<NormalizedJob, "source_key" | "company" | "official" | "active" | "employer_categories" | "employer_priority" | "employer_tags"> {
  return { source_key: sourceKeyFor(e), company: e.name, official: true, active: true, employer_categories: e.categories, employer_priority: e.priority, employer_tags: e.tags };
}

function result(jobs: NormalizedJob[], res: FetchResult, total: number): AdapterResult {
  // Hash only stable identity+update fields so cosmetic payload changes don't trigger reprocessing.
  const sig = jobs.map((j) => `${j.source_job_id}|${j.employer_updated_at ?? ""}|${j.title}|${j.locations.join(";")}`).sort().join("\n");
  return { jobs, stats: { total_listings: total, unique_companies: 1, bytes: res.bytes, not_modified: res.notModified }, etag: res.etag, last_modified: res.lastModified, content_hash: sha256(sig) };
}

// ---------- Greenhouse ----------
interface GhJob {
  id: number;
  title: string;
  absolute_url: string;
  updated_at?: string;
  first_published?: string;
  requisition_id?: string;
  location?: { name?: string };
  offices?: { name?: string; location?: string }[];
  content?: string;
  metadata?: { name?: string; value?: unknown; value_type?: string }[] | null;
  departments?: { name?: string }[];
  application_deadline?: string | null;
}

export function mapGreenhouse(e: EmployerRef, j: GhJob): NormalizedJob | undefined {
  if (!j || typeof j.id !== "number" || !j.title || !isDisplayableUrl(j.absolute_url)) return undefined;
  const locs = [j.location?.name ?? "", ...(j.offices ?? []).map((o) => o.location || o.name || "")].map(str).filter(Boolean);
  const uniq = [...new Set(locs)];
  const req = str(j.requisition_id);
  return {
    ...base(e),
    source_job_id: String(j.id),
    ats_key: `greenhouse:${e.token.toLowerCase()}:${j.id}`,
    title: j.title.trim(),
    locations: uniq,
    remote_type: detectRemoteType(uniq.join(" ") + " " + j.title),
    url: j.absolute_url,
    employer_posted_at: toIso(j.first_published),
    employer_updated_at: toIso(j.updated_at),
    requisition_id: req && !/see opening/i.test(req) ? req : undefined,
    description: j.content ? htmlToText(j.content).slice(0, 12000) : undefined,
    compensation: greenhouseComp(j.metadata),
    department: j.departments?.[0]?.name,
  };
}

function greenhouseComp(md: GhJob["metadata"]): Compensation | undefined {
  for (const m of md ?? []) {
    if (m?.value_type === "currency_range" && m.value && typeof m.value === "object") {
      const v = m.value as { unit?: string; min_value?: string; max_value?: string };
      const min = Number(v.min_value), max = Number(v.max_value);
      if (Number.isFinite(min) && Number.isFinite(max) && max > 0)
        return { kind: /total/i.test(m.name ?? "") ? "official_total" : "official_base", min, max, currency: v.unit ?? "USD", period: max < 1000 ? "hour" : "year", text: m.name, source: "Employer ATS (Greenhouse metadata)" };
    }
  }
  return undefined;
}

export async function fetchGreenhouse(e: EmployerRef, ctx: { etag?: string } = {}): Promise<AdapterResult> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(e.token)}/jobs`;
  const { data, res } = await fetchJson<{ jobs?: GhJob[] }>(url, { etag: ctx.etag, timeoutMs: 30_000, maxBytes: 15_000_000 });
  if (res.notModified) return result([], res, 0);
  if (!data || !Array.isArray(data.jobs)) throw new HttpError("schema drift: greenhouse jobs[] missing", res.status, false);
  const jobs = data.jobs.map((j) => mapGreenhouse(e, j)).filter((j): j is NormalizedJob => !!j);
  return result(jobs, res, data.jobs.length);
}

/** Official per-job detail (description + compensation metadata). */
export async function fetchGreenhouseDetail(token: string, id: string): Promise<{ description?: string; compensation?: Compensation; deadline?: string }> {
  const { data } = await fetchJson<GhJob>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs/${encodeURIComponent(id)}`, { timeoutMs: 20_000, maxBytes: 3_000_000, retries: 1 });
  if (!data) return {};
  return { description: data.content ? htmlToText(data.content).slice(0, 12000) : undefined, compensation: greenhouseComp(data.metadata), deadline: toIso(data.application_deadline ?? undefined) };
}

// ---------- Lever ----------
interface LeverJob {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  workplaceType?: string;
  categories?: { commitment?: string; location?: string; team?: string; allLocations?: string[] };
  descriptionPlain?: string;
  lists?: { text?: string; content?: string }[];
  additionalPlain?: string;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string } | null;
  country?: string;
}

export function mapLever(e: EmployerRef, j: LeverJob): NormalizedJob | undefined {
  if (!j || !j.id || !j.text || !isDisplayableUrl(j.hostedUrl)) return undefined;
  const locs = j.categories?.allLocations?.length ? j.categories.allLocations : j.categories?.location ? [j.categories.location] : [];
  const lists = (j.lists ?? []).map((l) => `${l.text ?? ""}\n${htmlToText(l.content ?? "")}`).join("\n\n");
  const desc = [j.descriptionPlain ?? "", lists, j.additionalPlain ?? ""].join("\n\n").trim();
  const wt = (j.workplaceType ?? "").toLowerCase();
  const sr = j.salaryRange;
  return {
    ...base(e),
    source_job_id: j.id,
    ats_key: `lever:${e.token.toLowerCase()}:${j.id}`,
    title: j.text.trim(),
    locations: locs.map(str).filter(Boolean),
    remote_type: wt === "remote" ? "remote" : wt === "hybrid" ? "hybrid" : wt === "onsite" || wt === "on-site" ? "onsite" : detectRemoteType(locs.join(" ")),
    employment_type: j.categories?.commitment,
    url: j.hostedUrl,
    employer_posted_at: toIso(j.createdAt),
    description: desc ? desc.slice(0, 12000) : undefined,
    compensation:
      sr && Number.isFinite(sr.min) && Number.isFinite(sr.max) && (sr.max ?? 0) > 0
        ? { kind: "official_base", min: sr.min, max: sr.max, currency: sr.currency ?? "USD", period: /hour/i.test(sr.interval ?? "") ? "hour" : "year", source: "Employer ATS (Lever salaryRange)" }
        : undefined,
    department: j.categories?.team,
    upstream_hints: { country: j.country },
  };
}

export async function fetchLever(e: EmployerRef, ctx: { etag?: string } = {}): Promise<AdapterResult> {
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(e.token)}?mode=json`;
  const { data, res } = await fetchJson<LeverJob[]>(url, { etag: ctx.etag, timeoutMs: 45_000, maxBytes: 40_000_000 });
  if (res.notModified) return result([], res, 0);
  if (!Array.isArray(data)) throw new HttpError("schema drift: lever array expected", res.status, false);
  const jobs = data.map((j) => mapLever(e, j)).filter((j): j is NormalizedJob => !!j);
  return result(jobs, res, data.length);
}

// ---------- Ashby ----------
interface AshbyJob {
  id: string;
  title: string;
  jobUrl: string;
  applyUrl?: string;
  publishedAt?: string;
  isListed?: boolean;
  isRemote?: boolean;
  workplaceType?: string;
  employmentType?: string;
  location?: string;
  secondaryLocations?: { location?: string }[];
  descriptionPlain?: string;
  department?: string;
  compensation?: { compensationTierSummary?: string; summaryComponents?: { compensationType?: string; minValue?: number; maxValue?: number; currencyCode?: string; interval?: string }[] };
  address?: { postalAddress?: { addressCountry?: string } };
}

export function mapAshby(e: EmployerRef, j: AshbyJob): NormalizedJob | undefined {
  if (!j || !j.id || !j.title || !isDisplayableUrl(j.jobUrl) || j.isListed === false) return undefined;
  const locs = [j.location ?? "", ...(j.secondaryLocations ?? []).map((s) => s.location ?? "")].map(str).filter(Boolean);
  const wt = (j.workplaceType ?? "").toLowerCase();
  const salary = j.compensation?.summaryComponents?.find((c) => /salary/i.test(c.compensationType ?? ""));
  let comp: Compensation | undefined;
  if (salary && Number.isFinite(salary.minValue) && Number.isFinite(salary.maxValue))
    comp = { kind: "official_base", min: salary.minValue, max: salary.maxValue, currency: salary.currencyCode ?? "USD", period: /hour/i.test(salary.interval ?? "") ? "hour" : "year", text: j.compensation?.compensationTierSummary, source: "Employer ATS (Ashby compensation)" };
  else if (j.compensation?.compensationTierSummary) comp = { kind: "official_unspecified", text: j.compensation.compensationTierSummary, source: "Employer ATS (Ashby compensation)" };
  return {
    ...base(e),
    source_job_id: j.id,
    ats_key: `ashby:${e.token.toLowerCase()}:${j.id}`,
    title: j.title.trim(),
    locations: [...new Set(locs)],
    remote_type: wt === "remote" || j.isRemote ? "remote" : wt === "hybrid" ? "hybrid" : wt === "onsite" ? "onsite" : "unknown",
    employment_type: j.employmentType,
    url: j.jobUrl,
    employer_posted_at: toIso(j.publishedAt),
    description: j.descriptionPlain ? j.descriptionPlain.slice(0, 12000) : undefined,
    compensation: comp,
    department: j.department,
    upstream_hints: { country: j.address?.postalAddress?.addressCountry },
  };
}

export async function fetchAshby(e: EmployerRef, ctx: { etag?: string } = {}): Promise<AdapterResult> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(e.token)}?includeCompensation=true`;
  const { data, res } = await fetchJson<{ jobs?: AshbyJob[] }>(url, { etag: ctx.etag, timeoutMs: 45_000, maxBytes: 40_000_000 });
  if (res.notModified) return result([], res, 0);
  if (!data || !Array.isArray(data.jobs)) throw new HttpError("schema drift: ashby jobs[] missing", res.status, false);
  const jobs = data.jobs.map((j) => mapAshby(e, j)).filter((j): j is NormalizedJob => !!j);
  return result(jobs, res, data.jobs.length);
}

// ---------- SmartRecruiters ----------
interface SrJob {
  id: string;
  name: string;
  refNumber?: string;
  releasedDate?: string;
  location?: { city?: string; region?: string; country?: string; remote?: boolean; hybrid?: boolean; fullLocation?: string };
  typeOfEmployment?: { label?: string };
  experienceLevel?: { id?: string; label?: string };
  department?: { label?: string };
  company?: { identifier?: string; name?: string };
}

export function mapSmartRecruiters(e: EmployerRef, j: SrJob): NormalizedJob | undefined {
  if (!j || !j.id || !j.name) return undefined;
  const loc = j.location?.fullLocation || [j.location?.city, j.location?.region, j.location?.country?.toUpperCase()].filter(Boolean).join(", ");
  return {
    ...base(e),
    source_job_id: j.id,
    ats_key: `smartrecruiters:${e.token.toLowerCase()}:${j.id}`,
    title: j.name.trim(),
    locations: loc ? [loc] : [],
    remote_type: j.location?.remote ? "remote" : j.location?.hybrid ? "hybrid" : "onsite",
    employment_type: j.typeOfEmployment?.label,
    url: `https://jobs.smartrecruiters.com/${encodeURIComponent(e.token)}/${encodeURIComponent(j.id)}`,
    employer_posted_at: toIso(j.releasedDate),
    requisition_id: j.refNumber,
    department: j.department?.label,
    upstream_hints: { experienceLevel: j.experienceLevel?.label, country: j.location?.country },
  };
}

export async function fetchSmartRecruiters(e: EmployerRef): Promise<AdapterResult> {
  const all: SrJob[] = [];
  let bytes = 0;
  let last: FetchResult | undefined;
  for (let offset = 0; offset < 2000; offset += 100) {
    const { data, res } = await fetchJson<{ content?: SrJob[]; totalFound?: number }>(
      `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(e.token)}/postings?limit=100&offset=${offset}&country=us`,
      { timeoutMs: 30_000, maxBytes: 10_000_000 },
    );
    last = res;
    bytes += res.bytes;
    if (!data || !Array.isArray(data.content)) throw new HttpError("schema drift: smartrecruiters content[] missing", res.status, false);
    all.push(...data.content);
    if (data.content.length < 100 || all.length >= (data.totalFound ?? 0)) break;
  }
  const jobs = all.map((j) => mapSmartRecruiters(e, j)).filter((j): j is NormalizedJob => !!j);
  return result(jobs, { ...(last as FetchResult), bytes }, all.length);
}

export async function fetchAts(e: EmployerRef, ctx: { etag?: string } = {}): Promise<AdapterResult> {
  switch (e.ats) {
    case "greenhouse":
      return fetchGreenhouse(e, ctx);
    case "lever":
      return fetchLever(e, ctx);
    case "ashby":
      return fetchAshby(e, ctx);
    case "smartrecruiters":
      return fetchSmartRecruiters(e);
  }
}
