/** URL canonicalization and ATS identity extraction (used for cross-source dedup and employer discovery). */

const TRACKING_PARAMS = /^(utm_[a-z]+|ref|refs|source|src|s|gh_src|lever-source|lever-origin|ashby_jid_src|trk|trackingid|campaign|mc_cid|mc_eid|fbclid|gclid|iis|iisn)$/i;

export function canonicalUrl(raw: string): string | undefined {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return undefined;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
  u.protocol = "https:";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  u.hash = "";
  const keep = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.test(k)).sort(([a], [b]) => a.localeCompare(b));
  u.search = "";
  for (const [k, v] of keep) u.searchParams.append(k, v);
  let s = u.toString();
  if (s.endsWith("/")) s = s.slice(0, -1);
  return s;
}

/** Is this a safe http(s) URL to show in a notification? */
export function isDisplayableUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export interface AtsRef {
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workday";
  token: string;
  jobId?: string;
}

/** Extract ATS board token (and job id when present) from a job URL. */
export function parseAtsUrl(raw: string): AtsRef | undefined {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return undefined;
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);
  // Greenhouse: boards.greenhouse.io/{token}/jobs/{id}, job-boards.greenhouse.io/{token}/jobs/{id}, boards.greenhouse.io/embed/job_app?for=x&token=id
  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host.endsWith(".greenhouse.io")) {
    if (parts[0] === "embed") {
      const t = u.searchParams.get("for");
      const id = u.searchParams.get("token") ?? undefined;
      return t ? { ats: "greenhouse", token: t.toLowerCase(), jobId: id } : undefined;
    }
    if (parts[0] && parts[0] !== "v1") {
      const id = parts[1] === "jobs" && parts[2] ? parts[2].match(/^\d+/)?.[0] : undefined;
      return { ats: "greenhouse", token: parts[0].toLowerCase(), jobId: id };
    }
  }
  // Company-hosted Greenhouse links: ...?gh_jid=123 — job id only, token unknown
  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    if (parts[0]) return { ats: "lever", token: parts[0].toLowerCase(), jobId: parts[1] };
  }
  if (host === "jobs.ashbyhq.com") {
    if (parts[0]) return { ats: "ashby", token: decodeURIComponent(parts[0]).toLowerCase(), jobId: parts[1] };
  }
  if (host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") {
    if (parts[0]) return { ats: "smartrecruiters", token: parts[0], jobId: parts[1]?.match(/^\d+/)?.[0] };
  }
  const wd = host.match(/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/);
  if (wd) {
    const site = parts.find((p) => !/^[a-z]{2}-[A-Z]{2}$/.test(p));
    const reqId = u.pathname.match(/_([A-Z]*-?\d[\w-]*)$/)?.[1];
    return { ats: "workday", token: `${wd[1]}/${site ?? ""}`, jobId: reqId };
  }
  return undefined;
}

/** Cross-source ATS identity: `${ats}:${token}:${jobId}` when the job id is known. */
export function atsKeyFromUrl(raw: string): string | undefined {
  const r = parseAtsUrl(raw);
  if (!r?.jobId) return undefined;
  return `${r.ats}:${r.token.toLowerCase()}:${r.jobId}`;
}

export function ghJidFromUrl(raw: string): string | undefined {
  try {
    return new URL(raw).searchParams.get("gh_jid") ?? undefined;
  } catch {
    return undefined;
  }
}

const REDIRECT_AGGREGATORS = ["indeed.com", "linkedin.com", "ziprecruiter.com", "glassdoor.com", "simplify.jobs", "zapply.jobs", "jobright.ai"];
export function isAggregatorRedirect(raw: string): boolean {
  try {
    const h = new URL(raw).hostname.toLowerCase();
    return REDIRECT_AGGREGATORS.some((d) => h === d || h.endsWith("." + d));
  } catch {
    return false;
  }
}
