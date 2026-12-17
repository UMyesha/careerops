import { z } from "zod";

/** Tri-state for facts about the candidate that may not be provided yet. */
export const TriState = z.union([z.literal(true), z.literal(false), z.literal("unknown")]).default("unknown");
export type TriState = z.infer<typeof TriState>;

export const ProfileSchema = z.object({
  candidate: z.object({
    location: z.string().default(""),
    education: z
      .array(
        z.object({
          degree: z.string(),
          field: z.string(),
          school: z.string().default(""),
          graduation: z.string().describe("YYYY-MM"),
        }),
      )
      .default([]),
    experience: z
      .object({
        professional_swe_years: z.number().default(0),
        swe_internships: z.number().default(0),
        other_roles: z.array(z.object({ role: z.string(), domain: z.string().default(""), years: z.number().nullable().default(null) })).default([]),
      })
      .default({ professional_swe_years: 0, swe_internships: 0, other_roles: [] }),
    coursework: z.array(z.string()).default([]),
    links: z.record(z.string(), z.string()).default({}),
    resume_path: z.string().default(""),
  }),
  work_authorization: z
    .object({
      us_work_authorized: TriState,
      needs_sponsorship_now: TriState,
      needs_sponsorship_future: TriState,
      us_citizen: TriState,
      security_clearance: z.enum(["none", "active", "unknown"]).default("unknown"),
    })
    .default({ us_work_authorized: "unknown", needs_sponsorship_now: "unknown", needs_sponsorship_future: "unknown", us_citizen: "unknown", security_clearance: "unknown" }),
  preferences: z
    .object({
      relocation: z.enum(["yes", "no", "case_by_case"]).default("case_by_case"),
      max_required_years: z.number().default(5),
      employment_types: z.array(z.string()).default(["full-time", "contract", "part-time", "fixed-term"]),
    })
    .default({ relocation: "case_by_case", max_required_years: 5, employment_types: ["full-time", "contract", "part-time", "fixed-term"] }),
  skills: z
    .object({
      /** ONLY skills the candidate can demonstrate. Never inferred. */
      verified: z.array(z.string()).default([]),
      learning: z.array(z.string()).default([]),
      /** Set true only once the verified list is complete. Until then, unlisted skills are UNKNOWN (not missing) and never lower a score. */
      complete: z.boolean().default(false),
    })
    .default({ verified: [], learning: [], complete: false }),
  projects: z
    .array(
      z.object({
        name: z.string(),
        summary: z.string().default(""),
        url: z.string().default(""),
        technologies: z.array(z.string()).default([]),
        domains: z.array(z.string()).default([]),
        technologies_confirmed: z.boolean().default(false),
      }),
    )
    .default([]),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const SourceSchema = z.object({
  key: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  kind: z.enum(["simplify_style", "headcount_csv", "ambicuity", "hn_algolia"]),
  url: z.string().url(),
  homepage: z.string().url(),
  format: z.string(),
  license: z.string(),
  permission: z.enum(["permitted", "unclear", "prohibited"]),
  permission_notes: z.string().default(""),
  attribution: z.string().default(""),
  claimed_update_frequency: z.string().default(""),
  observed_update_frequency: z.string().default(""),
  poll_every_min: z.number().int().min(5),
  stale_after_hours: z.number().default(48),
  important: z.boolean().default(false),
  max_bytes: z.number().default(40_000_000),
  limitations: z.string().default(""),
  manual_browse_url: z.string().default(""),
});
export type SourceConfig = z.infer<typeof SourceSchema>;
export const SourcesFileSchema = z.object({ sources: z.array(SourceSchema) });

export const Category = z.enum(["big_tech", "fintech", "healthtech", "startups", "other_tech"]);
export type Category = z.infer<typeof Category>;

export const EmployerSchema = z.object({
  name: z.string(),
  ats: z.enum(["greenhouse", "lever", "ashby", "smartrecruiters", "none"]),
  token: z.string().default(""),
  categories: z.array(Category).min(1),
  tags: z.array(z.string()).default([]),
  priority: z.enum(["high", "normal", "low"]).default("normal"),
  status: z.enum(["active", "paused", "blacklisted"]).default("active"),
  careers_url: z.string().default(""),
  coverage_note: z.string().default(""),
  funding: z.string().default(""),
  funding_source: z.string().default(""),
});
export type EmployerConfig = z.infer<typeof EmployerSchema>;
export const EmployersFileSchema = z.object({ employers: z.array(EmployerSchema) });

export const ScoringSchema = z.object({
  weights: z.object({
    role: z.number(),
    experience: z.number(),
    eligibility: z.number(),
    location: z.number(),
    skills: z.number(),
    freshness: z.number(),
    employer_priority: z.number(),
  }),
  thresholds: z.object({ P0: z.number(), P1: z.number(), P2: z.number() }),
  alerts: z.object({
    priorities: z.array(z.enum(["P0", "P1", "P2", "P3"])),
    priority_channel_for: z.array(z.enum(["P0", "P1", "P2", "P3"])),
    max_posted_age_days: z.number(),
    max_alerts_per_run: z.number(),
    muted_channels: z.array(z.string()).default([]),
    /** Individual (immediate) alerts; every other alertable job goes into the per-channel digest, once. */
    individual_priorities: z.array(z.enum(["P0", "P1", "P2", "P3"])).default(["P0", "P1"]),
    /** Priorities that ALSO need an explicit early-career signal to be individual. Default none (many suitable roles are unlabelled). */
    require_entry_signal_for: z.array(z.enum(["P0", "P1", "P2", "P3"])).default([]),
    digest_interval_minutes: z.number().min(10).default(60),
    digest_max_lines: z.number().min(1).max(25).default(15),
    late_alert_hours: z.number().default(24),
    expire_alert_hours: z.number().default(72),
  }),
  baseline: z.object({
    first_run_recent_hours: z.number(),
    first_run_priorities: z.array(z.enum(["P0", "P1", "P2", "P3"])),
    new_source_alert_window_days: z.number(),
  }),
  polling: z.object({
    tier_minutes: z.object({ high: z.number(), normal: z.number(), low: z.number(), dormant: z.number().default(360) }),
    run_deadline_seconds: z.number(),
    global_concurrency: z.number(),
    per_host_concurrency: z.record(z.string(), z.number()).default({}),
    default_host_concurrency: z.number(),
    detail_fetch_limit_per_run: z.number(),
    max_fetches_per_run: z.number().default(1500),
  }),
  /** Free-tier safeguards (Turso free plan: 10 M rows written, 500 M rows read per month). */
  budget: z
    .object({
      monthly_write_limit: z.number().default(10_000_000),
      monthly_read_limit: z.number().default(500_000_000),
      /** Reads are metered as rows returned; Turso bills rows scanned. This multiplier adds a safety margin. */
      read_scan_multiplier: z.number().default(3),
      /** Projected month usage above this fraction: economy mode 1 (non-high tiers polled half as often). */
      soft_fraction: z.number().default(0.6),
      /** Month-to-date usage above this fraction: economy mode 2 (feeds + high tier only). */
      hard_fraction: z.number().default(0.85),
    })
    .default({ monthly_write_limit: 10_000_000, monthly_read_limit: 500_000_000, read_scan_multiplier: 3, soft_fraction: 0.6, hard_fraction: 0.85 }),
  health: z.object({
    failures_before_broken: z.number(),
    watchdog_minutes: z.number(),
  }),
});
export type ScoringConfig = z.infer<typeof ScoringSchema>;

export const ClassificationSchema = z.object({
  big_tech_companies: z.array(z.string()),
  keyword_rules: z.record(Category, z.array(z.string())),
  company_overrides: z.record(z.string(), Category).default({}),
  job_overrides: z.record(z.string(), z.object({ category: Category.optional(), priority: z.string().optional(), eligibility: z.string().optional() })).default({}),
  /** Filled at load time from config/employers.yaml (normalized name -> categories), so feed listings from a known employer get its curated industry. */
  employer_categories: z.record(z.string(), z.array(Category)).default({}),
});
export type ClassificationConfig = z.infer<typeof ClassificationSchema>;
