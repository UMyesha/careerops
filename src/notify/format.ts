import type { Assessment, Compensation } from "../core/types.js";
import { truncate } from "../core/text.js";

/** Neutralize Discord mentions/markdown links from untrusted text. */
export function safeText(s: string | undefined, max = 1024): string {
  if (!s) return "";
  return truncate(
    s
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/@(everyone|here)/gi, "@​$1")
      .replace(/<@[!&]?\d+>/g, "[mention removed]")
      .replace(/<#\d+>/g, "[channel]")
      .replace(/\]\(/g, "] ("),
    max,
  );
}

export interface JobForAlert {
  id: string;
  company: string;
  title: string;
  url: string;
  locations: string[];
  remote_type: string;
  employment_type?: string;
  description?: string;
  description_source?: string;
  compensation?: Compensation;
  deadline?: string;
  employer_posted_at?: string;
  upstream_published_at?: string;
  first_seen_at: string;
  sources: { name: string; attribution?: string }[];
  dup_class: string;
  dup_note?: string;
  assessment: Assessment;
  official_url: boolean;
}

const CAT_LABEL: Record<string, string> = { big_tech: "Big Tech", fintech: "FinTech", healthtech: "HealthTech", startups: "Startups", other_tech: "Other Tech" };
const ELIG_LABEL: Record<string, string> = { eligible: "✅ Eligible", likely_eligible: "🟢 Likely eligible", stretch: "🟡 Stretch", uncertain: "❔ Uncertain", ineligible: "⛔ Ineligible" };
const COLORS: Record<string, number> = { P0: 0xe53935, P1: 0xfb8c00, P2: 0x1e88e5, P3: 0x757575, Excluded: 0x424242 };

export function compText(c?: Compensation): string {
  if (!c || c.kind === "none") return "Unavailable (not posted by employer)";
  const fmt = (v?: number) => (v === undefined ? "?" : c.period === "hour" ? `$${v}` : v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`);
  const label = c.kind === "official_total" ? "Official total comp" : c.kind === "official_base" ? "Official base" : "Official (as posted)";
  const range = c.min !== undefined || c.max !== undefined ? `${fmt(c.min)}–${fmt(c.max)}${c.period === "hour" ? "/hr" : "/yr"}` : (c.text ?? "");
  return `${label}: ${range}${c.text && c.min !== undefined && c.text !== range ? ` (${c.text})` : ""} — source: ${c.source}`;
}

function dateLine(job: JobForAlert): string {
  const d = (iso?: string) => (iso ? `<t:${Math.floor(new Date(iso).getTime() / 1000)}:R>` : "");
  const posted = job.employer_posted_at ? `Posted by employer ${d(job.employer_posted_at)}` : "Employer posting date unavailable — **newly discovered**";
  const up = job.upstream_published_at ? ` · added to upstream feed ${d(job.upstream_published_at)}` : "";
  return `${posted}${up} · first seen ${d(job.first_seen_at)}`;
}

export function experienceText(a: Assessment): string {
  const e = a.experience;
  if (e.min_years === undefined) return a.seniority === "entry" ? "Not stated (title signals entry-level)" : "Not stated in available text";
  const yrs = `${e.min_years}${e.max_years ? `–${e.max_years}` : "+"} yrs`;
  return `${yrs} (${e.required === true ? "required" : e.required === false ? "preferred" : "required vs preferred unclear"})`;
}

/** Build a Discord webhook payload (one embed). Respects Discord limits: title 256, field 1024, total < 6000. */
export function buildJobAlert(job: JobForAlert, kind: "new" | "reopened" | "retry" = "new"): Record<string, unknown> {
  const a = job.assessment;
  const prefix = kind === "retry" ? "(retry — may be a duplicate) " : kind === "reopened" ? "(reopened) " : job.dup_class === "reposted" ? "(repost) " : "";
  const loc = job.locations.length ? job.locations.slice(0, 3).join(" · ") + (job.locations.length > 3 ? ` +${job.locations.length - 3}` : "") : "Not stated";
  const fields: { name: string; value: string; inline?: boolean }[] = [
    { name: "Priority / score", value: `**${a.priority}** · ${a.score}/100 (prioritization aid, not an offer probability)`, inline: true },
    { name: "Category", value: `${CAT_LABEL[a.category] ?? a.category}`, inline: true },
    { name: "Eligibility", value: ELIG_LABEL[a.eligibility] ?? a.eligibility, inline: true },
    { name: "Location", value: safeText(`${loc} · ${job.remote_type}`, 300), inline: true },
    { name: "Type", value: safeText(job.employment_type || "Not stated", 100), inline: true },
    { name: "Experience", value: experienceText(a), inline: true },
    { name: "Compensation", value: safeText(compText(job.compensation), 400) },
    { name: "Dates", value: dateLine(job) },
  ];
  const elig = a.evidence.filter((e) => e.effect !== "pass" && e.effect !== "info").slice(0, 3).map((e) => `• ${e.detail}${e.snippet ? ` — “${truncate(e.snippet, 120)}”` : ""}`);
  fields.push({ name: "Eligibility notes", value: safeText(elig.length ? elig.join("\n") : a.evidence.length ? "No blocking requirements found in available text." : "Not assessed (no description).", 1024) });
  if (a.reasons.length) fields.push({ name: "Why it fits", value: safeText(a.reasons.slice(0, 5).map((r) => `• ${r}`).join("\n"), 1024) });
  const gaps = [...a.skills_missing_required.slice(0, 6).map((s) => `${s} (listed in requirements)`), ...a.skills_missing_preferred.slice(0, 4).map((s) => `${s} (preferred)`)];
  fields.push({ name: "Matching skills (verified only)", value: safeText(a.skills_matched.length ? a.skills_matched.join(", ") : "None matched (or no verified skills in profile yet)", 600) });
  if (a.skills_unconfirmed?.length) fields.push({ name: "Job technologies not yet in your profile (unknown, not gaps)", value: safeText(a.skills_unconfirmed.slice(0, 10).join(", "), 1024) });
  else fields.push({ name: "Basic skill gaps (vs verified skills)", value: safeText(gaps.length ? gaps.join(", ") : a.job_skills.length ? "None detected" : "No technologies detected in available text", 1024) });
  if (a.relevant_projects.length) fields.push({ name: "Projects to highlight", value: safeText(a.relevant_projects.map((p) => `• ${p.name} — ${p.why}`).join("\n"), 1024) });
  if (a.project_suggestions.length) fields.push({ name: "Project improvement (later)", value: safeText(a.project_suggestions[0], 400) });
  if (job.deadline) fields.push({ name: "Deadline", value: `<t:${Math.floor(new Date(job.deadline).getTime() / 1000)}:D>`, inline: true });
  if (job.dup_note) fields.push({ name: "Possible duplicate", value: safeText(job.dup_note, 300) });
  fields.push({
    name: "Next",
    value: safeText(
      `Deeper analysis, interview prep & networking are on demand: \`/careerops-analyze ${job.id}\` in Claude Code. Details: \`npm run show -- ${job.id}\`.${job.official_url ? "" : " ⚠️ Link is not on an employer/ATS domain — verify before applying."}`,
      600,
    ),
  });
  const summary = job.description ? safeText(job.description.replace(/\s+/g, " "), 350) : "_No description from this source._";
  const attribution = job.sources.map((s) => s.attribution || s.name).filter(Boolean).join(" · ");
  return {
    username: "CareerOps",
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: truncate(safeText(`${prefix}${job.company} — ${job.title}`, 256), 256),
        url: job.url,
        description: summary,
        color: COLORS[a.priority] ?? 0x757575,
        fields: fields.slice(0, 25),
        footer: { text: truncate(`${job.id} · Sources: ${attribution}`, 2000) },
        timestamp: new Date(job.first_seen_at).toISOString(),
      },
    ],
  };
}

export function buildStatusMessage(title: string, lines: string[]): Record<string, unknown> {
  return {
    username: "CareerOps status",
    allowed_mentions: { parse: [] },
    content: truncate(`**${safeText(title, 200)}**\n${lines.map((l) => safeText(l, 300)).join("\n")}`, 1990),
  };
}
