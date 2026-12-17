/**
 * Alternative opportunity discovery: apprenticeships, fellowships, residencies, recent-grad / off-cycle internships,
 * research roles, open-source programs, CodePath Tech Fellow roles, hackathons and career fairs.
 *
 * Deterministic and official-source only. No AI. Program facts are extracted from official page text and labelled as
 * extracted; anything not stated is reported as "not stated on page". External text is data, never instructions.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import YAML from "yaml";
import { z } from "zod";
import { ROOT } from "../config/load.js";
import { getMeta, setMetaStmt, type Db } from "../db/client.js";
import { compText, safeText } from "../notify/format.js";
import { enqueue } from "../notify/discord.js";
import { httpFetch } from "./http.js";
import { log } from "./log.js";
import { sha256 } from "./text.js";
import type { Assessment, Compensation } from "./types.js";

// ------------------------------------------------------------------------------------------------
// Config
// ------------------------------------------------------------------------------------------------

const ProgramSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  type: z.enum(["open_source", "fellowship", "apprenticeship", "residency", "codepath", "event", "research", "internship"]),
  url: z.string().url().optional(),
  ats: z.object({ kind: z.literal("greenhouse"), token: z.string().regex(/^[a-z0-9-]+$/) }).optional(),
  title_pattern: z.string().optional(),
});
export type ProgramConfig = z.infer<typeof ProgramSchema>;

export const OppConfigSchema = z.object({
  schedule_et: z.array(z.string().regex(/^\d\d:\d\d$/)).default(["08:00", "18:00"]),
  send_window_hours: z.number().default(6),
  channel: z.string().default("opportunities"),
  deadline_channel: z.string().default("deadlines"),
  deadline_reminder_days: z.array(z.number()).default([14, 7, 2]),
  event_reminder_days: z.array(z.number()).default([7, 1]),
  max_items_per_section: z.number().default(12),
  posting_types: z.array(z.string()).default([]),
  events: z
    .object({ mlh: z.object({ enabled: z.boolean(), url: z.string().url(), in_person_states: z.array(z.string()), note: z.string().default("") }).optional() })
    .default({}),
  programs: z.array(ProgramSchema).default([]),
  manual: z.array(z.object({ name: z.string(), url: z.string(), reason: z.string() })).default([]),
});
export type OppConfig = z.infer<typeof OppConfigSchema>;

export function loadOpportunitiesConfig(): OppConfig {
  const p = resolve(ROOT, "config/opportunities.yaml");
  return OppConfigSchema.parse(existsSync(p) ? YAML.parse(readFileSync(p, "utf8")) : {});
}

// ------------------------------------------------------------------------------------------------
// Slots (8 AM / 6 PM America/New_York, DST-aware)
// ------------------------------------------------------------------------------------------------

/** Local date/time parts in America/New_York. */
export function etParts(d: Date): { date: string; minutes: number } {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** The slot that is due now (if any): the latest slot already started today, still inside the send window. */
export function dueSlot(now: Date, cfg: OppConfig): string | undefined {
  const { date, minutes } = etParts(now);
  const starts = cfg.schedule_et.map((s) => ({ s, m: Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) })).sort((a, b) => b.m - a.m);
  const cur = starts.find((x) => minutes >= x.m);
  if (!cur || minutes - cur.m >= cfg.send_window_hours * 60) return undefined;
  return `${date}T${cur.s}`;
}

// ------------------------------------------------------------------------------------------------
// Page text and fact extraction
// ------------------------------------------------------------------------------------------------

const decodeEntities = (s: string) => s.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#34;/g, '"').replace(/&amp;/gi, "&");

export function htmlToText(html: string): string {
  return decodeEntities(decodeEntities(html))
    // HTML embedded as escaped strings inside JSON/JS (seen on careers pages)
    .replace(/\\u003c/gi, "<").replace(/\\u003e/gi, ">").replace(/\\u0026/gi, "&").replace(/\\[rnt]/g, " ").replace(/\\"/g, '"').replace(/\\\//g, "/")
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|br|tr|section|article)>|<br\s*\/?>/gi, ". ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&rsquo;|&apos;/gi, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/(\. ){2,}/g, ". ")
    .trim();
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE_RE = new RegExp(
  String.raw`\b(?:(${MONTHS.join("|")})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?|(\d{1,2})/(\d{1,2})/(20\d\d)|(20\d\d)-(\d\d)-(\d\d))\b`,
  "gi",
);

/** Dates mentioned in a snippet. Year-less dates resolve to the next occurrence on/after `now` - 30 days. */
export function parseDates(s: string, now: Date): Date[] {
  const out: Date[] = [];
  for (const m of s.matchAll(DATE_RE)) {
    let y: number, mo: number, d: number;
    if (m[1]) {
      mo = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3));
      d = Number(m[2]);
      y = m[3] ? Number(m[3]) : now.getUTCFullYear();
      if (!m[3] && Date.UTC(y, mo, d) < now.getTime() - 30 * 864e5) y++;
    } else if (m[4]) {
      mo = Number(m[4]) - 1;
      d = Number(m[5]);
      y = Number(m[6]);
    } else {
      y = Number(m[7]);
      mo = Number(m[8]) - 1;
      d = Number(m[9]);
    }
    if (mo < 0 || mo > 11 || d < 1 || d > 31) continue;
    out.push(new Date(Date.UTC(y, mo, d, 23, 59)));
  }
  return out;
}

export interface ProgramFacts {
  status: "open" | "closed" | "upcoming" | "unknown";
  status_snippet?: string;
  deadline?: string;
  deadline_snippet?: string;
  dates_snippet?: string;
  eligibility_snippet?: string;
  compensation_snippet?: string;
}

const CLOSED = /\b(applications? (are|is|have been|has been) (now )?closed|applications? closed|no longer accepting|not (currently )?accepting applications|application (period|window) (has )?(ended|closed)|closed for applications)\b/i;
const UPCOMING = /\b(applications? (will )?open(s)? (on|in|soon)|opening soon|join (the|our) (waitlist|wait list|interest list|mailing list)|sign up to be notified|get notified when)\b/i;
const OPEN = /\b(applications? (are|is) (now )?open|now accepting applications|(currently )?accepting applications|application (is )?now open|applications (are )?open (now|until|through))\b/i;
/** A bare "Apply now" button is not evidence that applications are open (it is often permanent navigation). */
const APPLY_LINK = /\bapply (now|today|here)\b/i;
/** Dates right after these words are program/batch start dates, not deadlines. */
const START_BEFORE = /\b(start(s|ing)?|begin(s|ning)?|runs?|batch(es)?|cohort|kick ?off|from)\b[^.]{0,25}$/i;
const DEADLINE_CTX = /\b(deadline|due|apply by|applications? (close|closes|due)|last day to apply|submit (your application )?by|closes on)\b/i;
const DATES_CTX = /\b(program (runs|dates|starts|begins|will run)|cohort (starts|begins|runs)|start date|runs from|takes place|internship period|coding period|batch(es)? (start|begin))\b/i;
/** Marketing about graduates' outcomes is neither the program's pay nor its eligibility. */
const OUTCOME = /\b(graduates|alumni|fellows) (earn|see|make|go on|land|report)|starting salar(y|ies)|income gains?|average salary|salary increase|according to\b/i;
const ELIG_CTX = /\b(eligib\w*|must be|open to|who can apply|requirements?|you (are|have) (at least|a|an)|graduat\w*|enrolled|at least 18|authorized to work|citizens?)\b/i;
const COMP_CTX = /\b(stipends?|salary|salaries|paid (internship|program|fellowship|apprenticeship|position|role|remote)|is paid|are paid|compensat\w*|per hour|hourly|\/hr\b|unpaid|tuition[- ]free|free of charge|no cost)\b/i;
const ELIG_STRONG = /\b(eligib\w*|must (be|have)|open to|who can apply|you (must|need to (be|have))|applicants (must|should)|requirements? (to apply|for applicants)|at least 18|authorized to work)\b/i;

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\s+[•·|]\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12 && s.length <= 400);
}

/** Extract facts from official page text. Conservative: unknown stays unknown. */
export function extractFacts(text: string, now: Date): ProgramFacts {
  const ss = sentences(text);
  const first = (re: RegExp) => ss.find((s) => re.test(s));
  const firstFact = (re: RegExp) => ss.find((s) => re.test(s) && !OUTCOME.test(s));
  const facts: ProgramFacts = { status: "unknown" };
  const closed = first(CLOSED);
  const applyLink = first(APPLY_LINK);
  const upcoming = first(UPCOMING);
  const open = first(OPEN);
  if (closed) Object.assign(facts, { status: "closed", status_snippet: closed });
  else if (upcoming) Object.assign(facts, { status: "upcoming", status_snippet: upcoming });
  else if (open) Object.assign(facts, { status: "open", status_snippet: open });

  // Deadline: in a deadline-context sentence, the earliest future date that is not introduced as a start date.
  // A deadline sentence whose dates are all past (or start dates) is kept as a snippet with no deadline.
  let best: { d: Date; s: string } | undefined;
  let pastOnly: string | undefined;
  for (const s of ss.filter((x) => DEADLINE_CTX.test(x))) {
    let any = false;
    for (const m of s.matchAll(DATE_RE)) {
      if (START_BEFORE.test(s.slice(0, m.index))) continue;
      for (const d of parseDates(m[0], now)) {
        any = true;
        if (d.getTime() >= now.getTime() - 864e5 && (!best || d < best.d)) best = { d, s };
      }
    }
    if (any && !best && !pastOnly) pastOnly = s;
  }
  if (best) Object.assign(facts, { deadline: best.d.toISOString(), deadline_snippet: best.s });
  else if (pastOnly) facts.deadline_snippet = pastOnly;
  if (facts.status === "unknown" && best) Object.assign(facts, { status: "open", status_snippet: best.s });
  if (facts.status === "unknown" && applyLink) facts.status_snippet = "Page shows an Apply link, but does not state whether applications are open.";
  facts.dates_snippet = first(DATES_CTX);
  facts.eligibility_snippet = firstFact(ELIG_STRONG) ?? firstFact(ELIG_CTX);
  facts.compensation_snippet = firstFact(COMP_CTX);
  return facts;
}

// ------------------------------------------------------------------------------------------------
// robots.txt (respected for every monitored page)
// ------------------------------------------------------------------------------------------------

const robotsCache = new Map<string, { allow: RegExp[]; disallow: RegExp[] }>();

function robotsRule(p: string): RegExp {
  const esc = p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + (esc.endsWith("\\$") ? esc.slice(0, -2) + "$" : esc));
}

export function parseRobots(txt: string): { allow: RegExp[]; disallow: RegExp[] } {
  const allow: RegExp[] = [];
  const disallow: RegExp[] = [];
  let applies = false;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase();
    const v = m[2].trim();
    if (k === "user-agent") {
      applies = lastWasAgent ? applies || v === "*" || /careerops/i.test(v) : v === "*" || /careerops/i.test(v);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!applies || !v) continue;
    if (k === "disallow") disallow.push(robotsRule(v));
    else if (k === "allow") allow.push(robotsRule(v));
  }
  return { allow, disallow };
}

export function robotsAllows(rules: { allow: RegExp[]; disallow: RegExp[] }, pathAndQuery: string): boolean {
  const len = (rs: RegExp[]) => Math.max(-1, ...rs.filter((r) => r.test(pathAndQuery)).map((r) => r.source.length));
  const a = len(rules.allow);
  const d = len(rules.disallow);
  return d < 0 || a >= d; // longest match wins; ties go to allow
}

async function robotsAllowed(url: string): Promise<boolean> {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    try {
      const r = await httpFetch(`${u.origin}/robots.txt`, { retries: 0 } as never);
      robotsCache.set(u.origin, parseRobots(r.status === 200 ? r.text : ""));
    } catch (e) {
      // 4xx robots.txt = no restrictions; network/5xx = be conservative and skip this cycle.
      const st = (e as { status?: number | null }).status;
      if (typeof st === "number" && st >= 400 && st < 500) robotsCache.set(u.origin, { allow: [], disallow: [] });
      else return false;
    }
  }
  return robotsAllows(robotsCache.get(u.origin)!, u.pathname + u.search);
}

// ------------------------------------------------------------------------------------------------
// Posting classification (jobs already ingested from official ATS boards / licensed feeds)
// ------------------------------------------------------------------------------------------------

export type PostingType = "apprenticeship" | "fellowship" | "residency" | "internship" | "research" | "codepath";

export function postingType(title: string, company: string, a?: Pick<Assessment, "is_internship">): PostingType | undefined {
  const t = title.toLowerCase();
  if (/^codepath\b/i.test(company.trim())) return "codepath";
  if (/\bapprentice(ship)?s?\b/.test(t)) return "apprenticeship";
  if (/\bfellow(ship)?s?\b/.test(t)) return "fellowship";
  if (/\bresiden(t|cy)\b/.test(t)) return "residency";
  if (/\bresearch (assistant|associate|engineer|software engineer|programmer|technician|scientist)\b/.test(t) && !/\b(phd|postdoc|post-doc)\b/.test(t)) return "research";
  if (a?.is_internship || /\b(intern|internship|co-?op)\b/.test(t)) return "internship";
  return undefined;
}

// ------------------------------------------------------------------------------------------------
// Monitors
// ------------------------------------------------------------------------------------------------

interface ProgramChange {
  id: string;
  name: string;
  type: string;
  url: string;
  facts: ProgramFacts;
  previous_status?: string;
  first_check: boolean;
}

async function checkProgram(db: Db, p: ProgramConfig, now: Date): Promise<ProgramChange | undefined> {
  const nowIso = now.toISOString();
  const prev = (await db.execute({ sql: `SELECT status, facts_hash, consecutive_failures FROM programs WHERE id = ?`, args: [p.id] })).rows[0];
  const fail = async (err: string) => {
    await db.execute({
      sql: `INSERT INTO programs (id, name, type, url, status, last_checked_at, last_error, consecutive_failures) VALUES (?, ?, ?, ?, 'unreachable', ?, ?, 1)
            ON CONFLICT(id) DO UPDATE SET last_checked_at = excluded.last_checked_at, last_error = excluded.last_error, consecutive_failures = consecutive_failures + 1`,
      args: [p.id, p.name, p.type, p.url ?? "", nowIso, err.slice(0, 200)],
    });
    return undefined;
  };
  if (!p.url) return undefined;
  try {
    if (!(await robotsAllowed(p.url))) return fail("disallowed by robots.txt");
    const r = await httpFetch(p.url, { retries: 1 } as never);
    const text = htmlToText(r.text);
    if (text.length < 300) return fail("page has too little readable text (JavaScript-rendered?)");
    const facts = extractFacts(text, now);
    const hash = sha256(JSON.stringify(facts)).slice(0, 16);
    const changed = !prev || String(prev.facts_hash) !== hash;
    await db.execute({
      sql: `INSERT INTO programs (id, name, type, url, status, deadline, facts, facts_hash, last_checked_at, last_ok_at, last_changed_at, last_error, consecutive_failures)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name, type = excluded.type, url = excluded.url, status = excluded.status, deadline = excluded.deadline,
              facts = excluded.facts, facts_hash = excluded.facts_hash, last_checked_at = excluded.last_checked_at, last_ok_at = excluded.last_ok_at,
              last_changed_at = CASE WHEN programs.facts_hash IS excluded.facts_hash THEN programs.last_changed_at ELSE excluded.last_changed_at END,
              last_error = NULL, consecutive_failures = 0`,
      args: [p.id, p.name, p.type, p.url, facts.status, facts.deadline ?? null, JSON.stringify(facts), hash, nowIso, nowIso, nowIso],
    });
    if (!changed) return undefined;
    return { id: p.id, name: p.name, type: p.type, url: p.url, facts, previous_status: prev ? String(prev.status) : undefined, first_check: !prev };
  } catch (e) {
    return fail(String((e as Error)?.message ?? e));
  }
}

const SENIOR_TITLE = /\b(senior|sr\.?|staff|principal|lead|manager|director|head of|vp)\b/i;

interface BoardPosting {
  id: string;
  program: string;
  title: string;
  location: string;
  url: string;
}

async function checkAtsBoard(db: Db, p: ProgramConfig, now: Date): Promise<BoardPosting[]> {
  if (!p.ats) return [];
  const nowIso = now.toISOString();
  const re = new RegExp(p.title_pattern ?? ".", "i");
  try {
    const r = await httpFetch(`https://boards-api.greenhouse.io/v1/boards/${p.ats.token}/jobs`, { retries: 1 } as never);
    const data = JSON.parse(r.text) as { jobs?: { id: number; title: string; absolute_url: string; location?: { name?: string } }[] };
    const out: BoardPosting[] = [];
    const seen: string[] = [];
    for (const j of data.jobs ?? []) {
      if (!re.test(j.title) || SENIOR_TITLE.test(j.title) || !/^https:\/\//.test(j.absolute_url)) continue;
      const id = `gh:${p.ats.token}:${j.id}`;
      seen.push(id);
      const ins = await db.execute({
        sql: `INSERT OR IGNORE INTO opp_postings (id, program_id, title, location, url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`,
        args: [id, p.id, j.title, j.location?.name ?? "", j.absolute_url, nowIso, nowIso],
      });
      if (ins.rowsAffected) out.push({ id, program: p.name, title: j.title, location: j.location?.name ?? "", url: j.absolute_url });
      else await db.execute({ sql: `UPDATE opp_postings SET last_seen_at = ?, status = 'open' WHERE id = ?`, args: [nowIso, id] });
    }
    // Successful fetch: postings no longer listed are closed (a failed fetch never closes anything).
    const open = (await db.execute({ sql: `SELECT id FROM opp_postings WHERE program_id = ? AND status = 'open'`, args: [p.id] })).rows.map((x) => String(x.id));
    for (const id of open) if (!seen.includes(id)) await db.execute({ sql: `UPDATE opp_postings SET status = 'closed' WHERE id = ?`, args: [id] });
    return out;
  } catch (e) {
    log.warn("opp_board_failed", { program: p.id, error: String((e as Error)?.name ?? "Error") });
    return [];
  }
}

interface EventRow {
  id: string;
  name: string;
  starts_at: string;
  ends_at?: string;
  location: string;
  format: string;
  url: string;
}

async function checkMlh(db: Db, cfg: OppConfig, now: Date): Promise<{ added: EventRow[]; ok: boolean }> {
  const m = cfg.events.mlh;
  if (!m?.enabled) return { added: [], ok: true };
  try {
    if (!(await robotsAllowed(m.url))) return { added: [], ok: false };
    const r = await httpFetch(m.url, { retries: 1 } as never);
    const raw = r.text.match(/<script data-page="app" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
    if (!raw) return { added: [], ok: false };
    const data = JSON.parse(raw) as { props?: { upcomingEvents?: unknown[] } };
    const states = m.in_person_states.map((s) => s.toLowerCase());
    const added: EventRow[] = [];
    for (const e of (data.props?.upcomingEvents ?? []) as Record<string, unknown>[]) {
      const slug = String(e.slug ?? "");
      const name = String(e.name ?? "");
      const startsAt = String(e.startsAt ?? "");
      if (!/^[a-z0-9-]+$/.test(slug) || !name || Number.isNaN(Date.parse(startsAt))) continue;
      const format = String(e.formatType ?? "unknown");
      const venue = (e.venueAddress ?? {}) as { city?: string; state?: string; country?: string };
      const local = venue.country === "US" && states.includes(String(venue.state ?? "").toLowerCase());
      if (!(format === "digital" || local)) continue;
      const site = typeof e.websiteUrl === "string" && /^https:\/\//.test(e.websiteUrl) ? e.websiteUrl : `https://www.mlh.com/events/${slug}`;
      const row: EventRow = { id: `mlh:${slug}`, name, starts_at: new Date(startsAt).toISOString(), ends_at: e.endsAt ? new Date(String(e.endsAt)).toISOString() : undefined, location: String(e.location ?? ""), format: String(e.formatLabel ?? format), url: site };
      const ins = await db.execute({
        sql: `INSERT OR IGNORE INTO opp_events (id, source, name, starts_at, ends_at, location, format, url, first_seen_at, last_seen_at) VALUES (?, 'mlh', ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [row.id, row.name, row.starts_at, row.ends_at ?? null, row.location, row.format, row.url, now.toISOString(), now.toISOString()],
      });
      if (ins.rowsAffected) added.push(row);
      else await db.execute({ sql: `UPDATE opp_events SET name = ?, starts_at = ?, ends_at = ?, location = ?, format = ?, url = ?, last_seen_at = ? WHERE id = ?`, args: [row.name, row.starts_at, row.ends_at ?? null, row.location, row.format, row.url, now.toISOString(), row.id] });
    }
    return { added, ok: true };
  } catch (e) {
    log.warn("opp_mlh_failed", { error: String((e as Error)?.name ?? "Error") });
    return { added: [], ok: false };
  }
}

// ------------------------------------------------------------------------------------------------
// Digest
// ------------------------------------------------------------------------------------------------

const TYPE_LABEL: Record<string, string> = {
  apprenticeship: "Apprenticeship", fellowship: "Fellowship", residency: "Residency", internship: "Internship", research: "Research",
  codepath: "CodePath", open_source: "Open source", event: "Career fair / event",
};
const NS = "not stated on page";
const day = (iso?: string) => (iso ? iso.slice(0, 10) : undefined);
const md = (s: string, n: number) => safeText(s, n).replace(/[[\]]/g, "");
const link = (label: string, url: string) => (/^https:\/\//.test(url) ? `[${md(label, 120)}](${url})` : md(label, 120));

interface PostingRow {
  id: string;
  company: string;
  title: string;
  url: string;
  locations: string[];
  eligibility: string;
  compensation?: Compensation;
  deadline?: string;
  posted?: string;
  type: PostingType;
}

async function newPostings(db: Db, cfg: OppConfig, since: string): Promise<PostingRow[]> {
  const rows = (
    await db.execute({
      sql: `SELECT id, company, title, url, locations, eligibility, compensation, deadline, employer_posted_at, assessment, priority FROM jobs
            WHERE status = 'open' AND first_seen_at > ? AND priority != 'Excluded' AND COALESCE(eligibility, '') != 'ineligible'
            ORDER BY first_seen_at DESC LIMIT 2000`,
      args: [since],
    })
  ).rows;
  const out: PostingRow[] = [];
  for (const r of rows) {
    let a: Assessment | undefined;
    try {
      a = JSON.parse(String(r.assessment)) as Assessment;
    } catch {
      a = undefined;
    }
    const type = postingType(String(r.title), String(r.company), a);
    if (!type || !cfg.posting_types.includes(type)) continue;
    out.push({
      id: String(r.id), company: String(r.company), title: String(r.title), url: String(r.url), locations: JSON.parse(String(r.locations ?? "[]")) as string[],
      eligibility: String(r.eligibility ?? "uncertain"), compensation: r.compensation ? (JSON.parse(String(r.compensation)) as Compensation) : undefined,
      deadline: r.deadline ? String(r.deadline) : undefined, posted: r.employer_posted_at ? String(r.employer_posted_at) : undefined, type,
    });
  }
  return out;
}

function programLines(c: ProgramChange): string {
  const f = c.facts;
  const status = f.status === "unknown" ? "status not stated on page" : `status: **${f.status}**${c.previous_status && c.previous_status !== f.status && !c.first_check ? ` (was ${c.previous_status})` : ""}`;
  return [
    `• ${link(c.name, c.url)} — ${TYPE_LABEL[c.type] ?? c.type} · ${status}`,
    `  Deadline: ${f.deadline ? `${day(f.deadline)} — “${md(f.deadline_snippet ?? "", 140)}”` : f.deadline_snippet ? `no upcoming date — “${md(f.deadline_snippet, 140)}”` : NS}`,
    `  Dates: ${f.dates_snippet ? `“${md(f.dates_snippet, 140)}”` : NS}`,
    `  Pay/cost mentioned: ${f.compensation_snippet ? `“${md(f.compensation_snippet, 120)}”` : NS}`,
    `  Eligibility mentioned: ${f.eligibility_snippet ? `“${md(f.eligibility_snippet, 160)}”` : NS}`,
    ...(f.status === "unknown" && f.status_snippet ? [`  _${md(f.status_snippet, 120)}_`] : []),
  ].join("\n");
}

function postingLine(p: PostingRow): string {
  const comp = p.compensation && p.compensation.kind !== "none" ? compText(p.compensation) : "pay not posted";
  return `• **${TYPE_LABEL[p.type]}** ${link(`${p.company} — ${p.title}`, p.url)} · ${md(p.locations.slice(0, 2).join("; ") || "location not stated", 60)} · ${p.eligibility.replace("_", " ")} · ${md(comp, 60)} · deadline ${day(p.deadline) ?? "not posted"} · open · \`${p.id}\``;
}

function eventLine(e: EventRow, note = ""): string {
  return `• ${link(e.name, e.url)} · ${day(e.starts_at)}${e.ends_at ? `→${day(e.ends_at)}` : ""} · ${md(e.format, 20)} · ${md(e.location, 50)}${note}`;
}

/** Discord limits: ≤ 10 embeds and ≤ 6000 characters across all embeds of one message. */
const MSG_EMBED_CHARS = 5500;
export function embedChars(e: Record<string, unknown>): number {
  const footer = (e.footer as { text?: string } | undefined)?.text ?? "";
  return String(e.title ?? "").length + String(e.description ?? "").length + footer.length;
}
export function packEmbeds(embeds: Record<string, unknown>[]): Record<string, unknown>[][] {
  const out: Record<string, unknown>[][] = [];
  let cur: Record<string, unknown>[] = [];
  let size = 0;
  for (const e of embeds) {
    const n = embedChars(e);
    if (cur.length && (size + n > MSG_EMBED_CHARS || cur.length >= 10)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(e);
    size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

function chunk(title: string, lines: string[], color: number, footer: string): Record<string, unknown>[] {
  const embeds: Record<string, unknown>[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const l of lines) {
    if (len + l.length + 1 > 3000 && cur.length) {
      embeds.push({ title, description: cur.join("\n"), color });
      cur = [];
      len = 0;
    }
    cur.push(l);
    len += l.length + 1;
  }
  if (cur.length) embeds.push({ title, description: cur.join("\n"), color });
  if (embeds.length) embeds[embeds.length - 1].footer = { text: footer };
  return embeds;
}

// ------------------------------------------------------------------------------------------------
// Entry point
// ------------------------------------------------------------------------------------------------

export interface OppResult {
  slot?: string;
  ran: boolean;
  programs_checked: number;
  programs_changed: number;
  programs_unreachable: number;
  board_new: number;
  events_new: number;
  postings_new: number;
  reminders: number;
  messages: number;
}

/**
 * Runs once per slot (8 AM / 6 PM ET). Safe to call from every poll and from the dedicated workflow:
 * the slot is claimed in `meta`, and every Discord message has a unique dedupe key.
 */
export async function runOpportunitiesIfDue(db: Db, opts: { now?: Date; force?: boolean; cfg?: OppConfig } = {}): Promise<OppResult> {
  const now = opts.now ?? new Date();
  const cfg = opts.cfg ?? loadOpportunitiesConfig();
  const res: OppResult = { ran: false, programs_checked: 0, programs_changed: 0, programs_unreachable: 0, board_new: 0, events_new: 0, postings_new: 0, reminders: 0, messages: 0 };
  const slot = opts.force ? `${etParts(now).date}T${String(Math.floor(etParts(now).minutes / 60)).padStart(2, "0")}:manual` : dueSlot(now, cfg);
  res.slot = slot;
  if (!slot) return res;
  if (!opts.force && (await getMeta(db, "opps_last_slot")) === slot) return res;
  await db.execute(setMetaStmt("opps_last_slot", slot)); // claim first: a crash mid-run skips the slot rather than double-sending
  res.ran = true;
  const since = (await getMeta(db, "opps_last_digest_at")) ?? new Date(now.getTime() - 3 * 864e5).toISOString();

  // 1. Official program pages and boards.
  const changes: ProgramChange[] = [];
  const boardNew: BoardPosting[] = [];
  for (const p of cfg.programs) {
    if (p.ats) {
      boardNew.push(...(await checkAtsBoard(db, p, now)));
      continue;
    }
    res.programs_checked++;
    const c = await checkProgram(db, p, now);
    if (c) changes.push(c);
  }
  res.programs_changed = changes.length;
  res.board_new = boardNew.length;
  res.programs_unreachable = Number((await db.execute(`SELECT COUNT(*) c FROM programs WHERE consecutive_failures > 0`)).rows[0].c);

  // 2. Events.
  const mlh = await checkMlh(db, cfg, now);
  res.events_new = mlh.added.length;

  // 3. Postings already ingested by the job pipeline.
  const postings = await newPostings(db, cfg, since);
  res.postings_new = postings.length;

  // 4. Digest.
  const max = cfg.max_items_per_section;
  const sections: Record<string, unknown>[] = [];
  const footer = "Facts are extracted from the official page or posting; verify on the official link before applying. CareerOps never applies or contacts anyone.";
  if (postings.length)
    sections.push(...chunk(`🎓 New early-career program postings (${postings.length})`, [...postings.slice(0, max * 2).map(postingLine), ...(postings.length > max * 2 ? [`…and ${postings.length - max * 2} more (npm run export)`] : [])], 0x2e7d32, footer));
  if (boardNew.length) sections.push(...chunk(`🧑‍🏫 New CodePath postings (${boardNew.length})`, boardNew.slice(0, max).map((b) => `• ${link(b.title, b.url)} · ${md(b.location || "location not stated", 60)} · open`), 0x6a1b9a, footer));
  if (changes.length) sections.push(...chunk(`📌 Program updates (${changes.length})`, changes.slice(0, max).map(programLines), 0x1565c0, footer));
  if (mlh.added.length) sections.push(...chunk(`🛠️ New hackathons — NY/NJ/CT/PA or online (${mlh.added.length})`, mlh.added.slice(0, max).map((e) => eventLine(e)), 0xef6c00, cfg.events.mlh?.note || footer));
  const header = `**CareerOps opportunities — ${slot.replace("T", " ")} ET**`;
  if (sections.length) {
    const messages = packEmbeds(sections);
    for (let i = 0; i < messages.length; i++) {
      await enqueue(db, { dedupeKey: `opps:${slot}:${i}`, channel: cfg.channel, payload: { username: "CareerOps", allowed_mentions: { parse: [] }, content: i === 0 ? header : undefined, embeds: messages[i] } });
      res.messages++;
    }
  } else {
    await enqueue(db, { dedupeKey: `opps:${slot}:0`, channel: cfg.channel, payload: { username: "CareerOps", allowed_mentions: { parse: [] }, content: `${header}\nNo new postings, program changes or events since the last digest. Programs monitored: ${res.programs_checked} (${res.programs_unreachable} unreachable).` } });
    res.messages++;
  }

  // 5. Deadline and event reminders (#deadlines), each sent once per window.
  res.reminders = await deadlineReminders(db, cfg, now);
  await db.execute(setMetaStmt("opps_last_digest_at", now.toISOString()));
  log.info("opportunities_complete", { ...res });
  return res;
}

const MAX_REMINDERS_PER_SLOT = 15; // the rest are sent at the next slot (still inside their window)

async function deadlineReminders(db: Db, cfg: OppConfig, now: Date): Promise<number> {
  let n = 0;
  const daysLeft = (iso: string) => Math.ceil((new Date(iso).getTime() - now.getTime()) / 864e5);
  const pick = (left: number, windows: number[]) => [...windows].sort((a, b) => a - b).find((w) => left <= w);
  const items: { key: string; line: string }[] = [];
  for (const r of (await db.execute(`SELECT id, name, url, deadline, facts FROM programs WHERE deadline IS NOT NULL AND consecutive_failures = 0`)).rows) {
    const left = daysLeft(String(r.deadline));
    const w = left >= 0 ? pick(left, cfg.deadline_reminder_days) : undefined;
    if (w === undefined) continue;
    const f = JSON.parse(String(r.facts)) as ProgramFacts;
    items.push({ key: `deadline:program:${r.id}:${day(String(r.deadline))}:${w}`, line: `• ${link(String(r.name), String(r.url))} — application deadline **${day(String(r.deadline))}** (${left} day${left === 1 ? "" : "s"}) — “${md(f.deadline_snippet ?? "", 140)}”` });
  }
  for (const r of (await db.execute(`SELECT id, company, title, url, deadline FROM jobs WHERE status = 'open' AND deadline IS NOT NULL AND priority IN ('P0','P1','P2') AND COALESCE(eligibility,'') != 'ineligible'`)).rows) {
    const left = daysLeft(String(r.deadline));
    const w = left >= 0 ? pick(left, cfg.deadline_reminder_days) : undefined;
    if (w === undefined) continue;
    items.push({ key: `deadline:job:${r.id}:${day(String(r.deadline))}:${w}`, line: `• ${link(`${r.company} — ${r.title}`, String(r.url))} — posted deadline **${day(String(r.deadline))}** (${left} day${left === 1 ? "" : "s"}) · \`${r.id}\`` });
  }
  for (const r of (await db.execute({ sql: `SELECT id, name, url, starts_at, ends_at, location, format FROM opp_events WHERE starts_at > ?`, args: [now.toISOString()] })).rows) {
    const left = daysLeft(String(r.starts_at));
    const w = pick(left, cfg.event_reminder_days);
    if (w === undefined) continue;
    items.push({ key: `deadline:event:${r.id}:${w}`, line: `${eventLine({ id: String(r.id), name: String(r.name), url: String(r.url), starts_at: String(r.starts_at), ends_at: r.ends_at ? String(r.ends_at) : undefined, location: String(r.location), format: String(r.format) })} — starts in ${left} day${left === 1 ? "" : "s"}` });
  }
  // One message per reminder keeps each one independently de-duplicated.
  for (const it of items.slice(0, MAX_REMINDERS_PER_SLOT)) {
    if (await enqueue(db, { dedupeKey: it.key, channel: cfg.deadline_channel, payload: { username: "CareerOps", allowed_mentions: { parse: [] }, content: `⏰ ${it.line}` } })) n++;
  }
  return n;
}
