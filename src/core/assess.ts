import type { ClassificationConfig, Profile, ScoringConfig } from "../config/schemas.js";
import { classify } from "./classify.js";
import { assessEligibility } from "./eligibility.js";
import { classifyLocations, isRemoteUnverified } from "./location.js";
import { isInternship, roleTier, seniority } from "./roles.js";
import { matchSkills } from "./skills.js";
import type { Assessment, Eligibility, NormalizedJob, Priority } from "./types.js";

/** Cheap pre-filter applied before storing anything (keeps DB writes proportional to relevant jobs only). */
export function isCandidate(job: Pick<NormalizedJob, "title" | "locations" | "remote_type">): boolean {
  if (roleTier(job.title) === "irrelevant") return false;
  if (classifyLocations(job.locations, job.remote_type, job.title) === "non_us") return false;
  return true;
}

const ELIG_VALUE: Record<Eligibility, number> = { eligible: 1, likely_eligible: 0.85, uncertain: 0.6, stretch: 0.45, ineligible: 0 };
const LOC_VALUE: Record<string, number> = { nyc: 1, nj: 0.95, remote_us: 0.9, nearby: 0.85, us: 0.6, unknown: 0.5, non_us: 0 };
const ROLE_VALUE = { core: 1, specialized: 0.85, alternative: 0.7, irrelevant: 0 } as const;

export interface AssessContext {
  profile: Profile;
  scoring: ScoringConfig;
  classification: ClassificationConfig;
  now?: Date;
}

export function assess(job: NormalizedJob & { id?: string }, ctx: AssessContext): Assessment {
  const now = ctx.now ?? new Date();
  const tier = roleTier(job.title);
  const sen = seniority(job.title);
  const intern = isInternship(job.title);
  const locClass = classifyLocations(job.locations, job.remote_type, job.title);
  const { category, tags } = classify(ctx.classification, {
    jobId: job.id,
    company: job.company,
    title: job.title,
    description: job.description,
    employerCategories: job.employer_categories,
    employerTags: job.employer_tags,
    upstreamCategory: (job.upstream_hints as { category?: unknown } | undefined)?.category,
  });
  if (intern) tags.push("internship");
  const elig = assessEligibility(ctx.profile, job.title, job.description, { isInternship: intern, locationClass: locClass, seniority: sen });
  if (isRemoteUnverified(job.locations)) elig.evidence.push({ rule: "location", detail: "Listed as remote without a country; confirm it is open to US-based workers.", effect: "info" });
  const sk = matchSkills(ctx.profile, job.title, job.description);

  // ---- component scores (0..1) ----
  const exp = elig.experience;
  let expScore: number;
  if (sen === "senior") expScore = 0;
  else if (exp.min_years === undefined) expScore = sen === "entry" ? 1 : 0.7;
  else if (exp.required === false) expScore = 0.85;
  else if (exp.min_years <= 2) expScore = 1;
  else if (exp.min_years <= 3) expScore = 0.7;
  else if (exp.min_years <= 5) expScore = 0.35;
  else expScore = 0.05;
  if (sen === "entry" && expScore < 1) expScore = Math.min(1, expScore + 0.15);

  const matchRatio = sk.job_skills.length === 0 ? 0.5 : Math.min(1, sk.matched.length / Math.max(3, Math.min(8, sk.job_skills.length)));
  // Incomplete profile: unlisted skills are unknown, so skills can only raise the score above neutral, never lower it.
  const skillScore = ctx.profile.skills.complete ? matchRatio : Math.max(0.5, matchRatio);
  const posted = job.employer_posted_at ? new Date(job.employer_posted_at) : undefined;
  const ageDays = posted ? (now.getTime() - posted.getTime()) / 864e5 : undefined;
  const fresh = ageDays === undefined ? 0.5 : ageDays <= 1 ? 1 : ageDays <= 3 ? 0.8 : ageDays <= 7 ? 0.6 : ageDays <= 30 ? 0.3 : 0.1;
  const empPri = job.employer_priority === "high" ? 1 : job.employer_priority === "normal" ? 0.5 : job.employer_priority === undefined ? 0.5 : 0;

  const comps: Record<string, number> = {
    role: ROLE_VALUE[tier],
    experience: expScore,
    eligibility: ELIG_VALUE[elig.eligibility],
    location: LOC_VALUE[locClass] ?? 0.5,
    skills: skillScore,
    freshness: fresh,
    employer_priority: empPri,
  };
  const w = ctx.scoring.weights;
  const totalW = Object.values(w).reduce((a, b) => a + b, 0);
  let score = 0;
  const breakdown: Record<string, number> = {};
  for (const [k, v] of Object.entries(comps)) {
    const pts = (v * (w as Record<string, number>)[k] * 100) / totalW;
    breakdown[k] = Math.round(pts * 10) / 10;
    score += pts;
  }
  score = Math.round(score);

  // ---- priority ----
  let priority: Priority;
  const th = ctx.scoring.thresholds;
  if (tier === "irrelevant" || sen === "senior" || elig.eligibility === "ineligible" || locClass === "non_us") priority = "Excluded";
  else if (score >= th.P0) priority = "P0";
  else if (score >= th.P1) priority = "P1";
  else if (score >= th.P2) priority = "P2";
  else priority = "P3";
  if (intern && (priority === "P0" || priority === "P1")) priority = "P2"; // internships routed separately; capped
  const override = job.id ? ctx.classification.job_overrides[job.id] : undefined;
  if (override?.priority && ["P0", "P1", "P2", "P3", "Excluded"].includes(override.priority)) priority = override.priority as Priority;
  let eligibility = elig.eligibility;
  if (override?.eligibility && ["eligible", "likely_eligible", "stretch", "uncertain", "ineligible"].includes(override.eligibility)) eligibility = override.eligibility as Eligibility;

  // ---- explanations ----
  const reasons: string[] = [];
  const concerns: string[] = [];
  if (tier === "core") reasons.push("Core software engineering role");
  else if (tier === "specialized") reasons.push("Specialized engineering role in your target set");
  else if (tier === "alternative") reasons.push("Engineering-adjacent entry point with hands-on technical work");
  if (sen === "entry") reasons.push("Title signals entry-level / early-career");
  if (locClass === "nyc") reasons.push("NYC location");
  else if (locClass === "nj" || locClass === "nearby") reasons.push("Near NYC");
  else if (locClass === "remote_us") reasons.push("Remote");
  if (exp.min_years !== undefined && exp.min_years <= 2 && exp.required !== false) reasons.push(`Experience ask (${exp.min_years}+ yrs) fits your level`);
  if (sk.matched.length) reasons.push(`Matches verified skills: ${sk.matched.slice(0, 5).join(", ")}`);
  if (sk.relevant_projects.length) reasons.push(`Relevant project: ${sk.relevant_projects[0].name}`);
  if (/healthtech/.test(tags.join(" ")) && ctx.profile.candidate.experience.other_roles.some((r) => /health/i.test(r.domain))) reasons.push("Healthcare domain background is relevant");
  if (category === "fintech" && ctx.profile.candidate.education.some((e) => /finance/i.test(e.field))) reasons.push("Finance degree is relevant");
  for (const e of elig.evidence) if (e.effect === "fail" || e.effect === "unknown" || e.effect === "stretch") concerns.push(e.detail);
  if (!ctx.profile.skills.complete) concerns.push("Skill fit not fully assessed: profile skills list is incomplete (unlisted skills treated as unknown, no penalty)");

  return {
    category,
    tags: [...new Set(tags)],
    role_tier: tier,
    seniority: sen,
    is_internship: intern,
    experience: { min_years: exp.min_years, max_years: exp.max_years, required: exp.required, snippet: exp.snippet },
    eligibility,
    evidence: elig.evidence,
    location_class: locClass,
    skills_matched: sk.matched,
    skills_missing_required: ctx.profile.skills.complete ? sk.missing_required : [],
    skills_missing_preferred: ctx.profile.skills.complete ? sk.missing_preferred : [],
    skills_unconfirmed: ctx.profile.skills.complete ? [] : [...new Set([...sk.missing_required, ...sk.missing_preferred])],
    job_skills: sk.job_skills,
    relevant_projects: sk.relevant_projects,
    project_suggestions: sk.suggestions,
    score,
    score_breakdown: breakdown,
    priority,
    reasons,
    concerns,
  };
}
