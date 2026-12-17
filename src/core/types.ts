import type { Category } from "../config/schemas.js";

export type RemoteType = "remote" | "hybrid" | "onsite" | "unknown";

export interface Compensation {
  /** official = posted by employer (or employer data relayed by a feed); estimate = credible external data; none = unavailable */
  kind: "official_base" | "official_total" | "official_unspecified" | "none";
  min?: number;
  max?: number;
  currency?: string;
  period?: "year" | "hour" | "month" | "unknown";
  text?: string;
  source: string;
}

/** What every adapter produces. Fields the source does not provide stay undefined — never invented. */
export interface NormalizedJob {
  source_key: string;
  /** Stable id within the source. */
  source_job_id: string;
  /** Verified ATS identity when derivable, e.g. greenhouse:stripe:8172510 */
  ats_key?: string;
  company: string;
  title: string;
  locations: string[];
  remote_type: RemoteType;
  employment_type?: string;
  url: string;
  /** Employer-reported (from official ATS or relayed by feed) posting timestamp, ISO. */
  employer_posted_at?: string;
  employer_updated_at?: string;
  /** When the upstream feed published/added the listing (feeds only). */
  upstream_published_at?: string;
  description?: string;
  compensation?: Compensation;
  department?: string;
  requisition_id?: string;
  /** Hints from upstream (e.g. sponsorship flags). Stored, never trusted for eligibility. */
  upstream_hints?: Record<string, unknown>;
  /** True when the source is the employer's own ATS. */
  official: boolean;
  active: boolean;
  /** Employer watchlist categories when known (direct ATS). */
  employer_categories?: Category[];
  employer_priority?: "high" | "normal" | "low" | "dormant";
  employer_tags?: string[];
}

export interface FetchStats {
  total_listings: number;
  unique_companies: number;
  bytes: number;
  not_modified: boolean;
}

export interface AdapterResult {
  jobs: NormalizedJob[];
  stats: FetchStats;
  etag?: string;
  last_modified?: string;
  /** hash of the relevant raw payload; unchanged => skip processing */
  content_hash: string;
}

export type Eligibility = "eligible" | "likely_eligible" | "stretch" | "uncertain" | "ineligible";
export type Priority = "P0" | "P1" | "P2" | "P3" | "Excluded";

export interface Evidence {
  rule: string;
  detail: string;
  snippet?: string;
  effect: "pass" | "fail" | "unknown" | "stretch" | "info";
}

export interface Assessment {
  category: Category;
  tags: string[];
  role_tier: "core" | "specialized" | "alternative" | "irrelevant";
  seniority: "entry" | "junior_mid" | "senior" | "unknown";
  is_internship: boolean;
  experience: { min_years?: number; max_years?: number; required: boolean | "unknown"; snippet?: string };
  eligibility: Eligibility;
  evidence: Evidence[];
  location_class: "nyc" | "nj" | "nearby" | "remote_us" | "us" | "unknown" | "non_us";
  skills_matched: string[];
  skills_missing_required: string[];
  skills_missing_preferred: string[];
  /** Job technologies not in an incomplete profile: unknown, not gaps. Optional for rows assessed before 2026-12-17. */
  skills_unconfirmed?: string[];
  job_skills: string[];
  relevant_projects: { name: string; why: string }[];
  project_suggestions: string[];
  score: number;
  score_breakdown: Record<string, number>;
  priority: Priority;
  reasons: string[];
  concerns: string[];
}
