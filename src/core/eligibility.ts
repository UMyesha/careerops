import type { Profile } from "../config/schemas.js";
import type { Eligibility, Evidence } from "./types.js";
import { splitSections } from "./skills.js";

/**
 * Deterministic eligibility. Separates eligibility from competitiveness:
 *  - ineligible ONLY when an explicit mandatory requirement is known to be unmet
 *  - unknown facts (work authorization, missing description) => uncertain, never failed
 *  - missing preferred qualifications never disqualify
 */

export interface ExperienceReq {
  min_years?: number;
  max_years?: number;
  required: boolean | "unknown";
  snippet?: string;
}

const WORDNUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

function snippetAround(text: string, idx: number, len = 160): string {
  const start = Math.max(0, idx - 60);
  return text.slice(start, start + len).replace(/\s+/g, " ").trim();
}

export function parseExperience(description: string | undefined): ExperienceReq {
  if (!description) return { required: "unknown" };
  const { required, preferred, structured } = splitSections(description);
  const re = /(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2}))?\s*\+?\s*(?:years?|yrs?)(?:'|’)?\s*(?:of\s+)?(?:[a-z/\-,]+\s+){0,6}?(?:experience|exp\b)/gi;
  const find = (text: string) => {
    let best: { min: number; max?: number; idx: number; text: string } | undefined;
    for (const m of text.matchAll(re)) {
      const min = WORDNUM[m[1].toLowerCase()] ?? Number(m[1]);
      const max = m[2] ? Number(m[2]) : undefined;
      if (!Number.isFinite(min) || min > 20) continue;
      if (!best || min < best.min) best = { min, max, idx: m.index ?? 0, text };
    }
    return best;
  };
  const req = find(structured ? required : description);
  if (req) {
    // Is the matched sentence itself phrased as preferred?
    const sentence = snippetAround(req.text, req.idx, 220);
    const inlinePreferred = /(preferred|nice to have|a plus|bonus|ideally)/i.test(sentence);
    return { min_years: req.min, max_years: req.max, required: inlinePreferred ? false : structured ? true : "unknown", snippet: snippetAround(req.text, req.idx) };
  }
  const pref = structured ? find(preferred) : undefined;
  if (pref) return { min_years: pref.min, max_years: pref.max, required: false, snippet: snippetAround(pref.text, pref.idx) };
  if (/\b(no (prior |previous )?experience (required|necessary)|0\s*(?:-|–|to)\s*[12] years)\b/i.test(description)) return { min_years: 0, required: true, snippet: "no experience required" };
  return { required: "unknown" };
}

function gradMonth(profile: Profile): Date | undefined {
  const cs = profile.candidate.education.find((e) => /computer|software|information|data/i.test(e.field)) ?? profile.candidate.education[0];
  const m = cs?.graduation?.match(/^(\d{4})-(\d{2})$/);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : undefined;
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11, spring: 4, summer: 7, fall: 11, winter: 11 };

function parseMonthYear(s: string): Date | undefined {
  const m = s.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec|spring|summer|fall|winter)?[a-z]*\.?\s*(20\d{2})/);
  if (!m) return undefined;
  return new Date(Date.UTC(Number(m[2]), m[1] ? MONTHS[m[1]] : 5, 1));
}

export interface EligibilityResult {
  eligibility: Eligibility;
  evidence: Evidence[];
  experience: ExperienceReq;
}

export function assessEligibility(profile: Profile, title: string, description: string | undefined, opts: { isInternship: boolean; locationClass: string; seniority: string }): EligibilityResult {
  const ev: Evidence[] = [];
  const text = description ?? "";
  const lower = text.toLowerCase();
  const exp = parseExperience(description);
  const wa = profile.work_authorization;
  const grad = gradMonth(profile);
  const haveYears = profile.candidate.experience.professional_swe_years;

  if (!description) ev.push({ rule: "description", detail: "Full description not available from this source; eligibility based on title/location only.", effect: "unknown" });

  // --- Location ---
  if (opts.locationClass === "non_us") ev.push({ rule: "location", detail: "Listed locations are outside the United States.", effect: "fail" });

  // --- Experience ---
  if (exp.min_years !== undefined) {
    const label = `${exp.min_years}${exp.max_years ? `–${exp.max_years}` : "+"} years`;
    if (exp.required === true || exp.required === "unknown") {
      if (exp.min_years <= Math.max(2, haveYears)) ev.push({ rule: "experience", detail: `Asks for ${label}${exp.required === "unknown" ? " (required vs preferred unclear)" : " (required)"}; within the 0–2 year primary range.`, snippet: exp.snippet, effect: "pass" });
      else if (exp.min_years <= profile.preferences.max_required_years) ev.push({ rule: "experience", detail: `Asks for ${label}${exp.required === true ? " (required)" : ""}; above your current experience — stretch.`, snippet: exp.snippet, effect: "stretch" });
      else ev.push({ rule: "experience", detail: `Requires ${label}, beyond the 5-year stretch limit.`, snippet: exp.snippet, effect: exp.required === true ? "fail" : "stretch" });
    } else {
      ev.push({ rule: "experience", detail: `${label} listed as preferred, not required.`, snippet: exp.snippet, effect: "info" });
    }
  } else if (description) {
    ev.push({ rule: "experience", detail: "No explicit years-of-experience requirement found.", effect: "pass" });
  }
  if (opts.seniority === "senior") ev.push({ rule: "seniority", detail: "Title indicates a senior/staff/lead/manager level (excluded from alerts unless overridden; not an eligibility failure).", effect: "info" });

  // --- Current enrollment ---
  const enrollRe = /(must be (currently )?(enrolled|pursuing)|currently (enrolled|pursuing) (in )?(a |an )?(bachelor|master|ph\.?d|degree|undergraduate|graduate)|returning to (school|university|your studies)|rising (junior|senior)|at least one (semester|quarter|term) (of school )?remaining)/i;
  const em = text.match(enrollRe);
  if (em) {
    const mandatory = /must|required|only|eligible/i.test(snippetAround(text, em.index ?? 0, 200));
    ev.push({ rule: "enrollment", detail: `Requires current student enrollment; you graduated ${profile.candidate.education[0]?.graduation ?? "already"}.`, snippet: snippetAround(text, em.index ?? 0), effect: mandatory ? "fail" : "unknown" });
  } else if (opts.isInternship) {
    ev.push({ rule: "enrollment", detail: "Internship — many require current enrollment; none stated in available text. Verify.", effect: "unknown" });
  }

  // --- Graduation window ---
  const gw = text.match(/graduat(?:e|ing|ion)[^.\n]{0,40}?(?:between|from)\s+([a-z]+\.?\s*20\d{2})\s+(?:and|to|–|-)\s+([a-z]+\.?\s*20\d{2})/i) ?? text.match(/graduat(?:e|ing|ion) date (?:of|between|from)?\s*([a-z]+\.?\s*20\d{2})\s*(?:–|-|to|and)\s*([a-z]+\.?\s*20\d{2})/i);
  if (gw && grad) {
    const a = parseMonthYear(gw[1]), b = parseMonthYear(gw[2]);
    if (a && b) {
      const ok = grad >= new Date(a.getTime() - 31 * 864e5) && grad <= new Date(b.getTime() + 31 * 864e5);
      ev.push({ rule: "graduation_window", detail: ok ? `Graduation window includes your graduation date.` : `Graduation window ${gw[1]}–${gw[2]} excludes your graduation date.`, snippet: snippetAround(text, gw.index ?? 0), effect: ok ? "pass" : "fail" });
    }
  } else {
    const gy = text.match(/(class of|graduating (in|by)|expected graduation (in|of|by)?)\s*(20\d{2})/i);
    if (gy && grad && Number(gy[4]) > grad.getUTCFullYear()) ev.push({ rule: "graduation_window", detail: `Targets graduates of ${gy[4]}; you graduated ${grad.getUTCFullYear()}.`, snippet: snippetAround(text, gy.index ?? 0), effect: "unknown" });
  }

  // --- Previous internship required ---
  const im = text.match(/(previous|prior|at least one|1\+?)\s+(software (engineering )?)?internships?\s+(experience\s+)?(is\s+)?(required|needed)/i);
  if (im) {
    const fail = profile.candidate.experience.swe_internships === 0;
    ev.push({ rule: "internship_required", detail: fail ? "Requires prior internship experience; profile lists none." : "Requires prior internship; you have one.", snippet: snippetAround(text, im.index ?? 0), effect: fail ? "fail" : "pass" });
  }

  // --- Advanced degree required (title-level signals are explicit; description-level ones need "required") ---
  const hasMasters = profile.candidate.education.some((e) => /master|ms\b|m\.s\.|mba|meng/i.test(e.degree));
  const hasPhd = profile.candidate.education.some((e) => /ph\.?d|doctor/i.test(e.degree));
  if (/\bph\.?d\.?\b/i.test(title) && !hasPhd) ev.push({ rule: "degree_level", detail: "Title indicates a PhD-level role/program; profile has no PhD.", snippet: title, effect: "fail" });
  else if (/\(?\bmaster'?s\b\)?/i.test(title) && !hasMasters && !hasPhd) ev.push({ rule: "degree_level", detail: "Title indicates a Master's degree is required; profile lists bachelor's degrees.", snippet: title, effect: "fail" });
  else {
    const adv = text.match(/(master'?s|ph\.?d\.?|doctorate)( degree)? (is |are )?(required|mandatory)|(must|required to) (have|hold) an? (master'?s|ph\.?d)/i);
    if (adv && !hasMasters && !hasPhd) ev.push({ rule: "degree_level", detail: "Advanced degree stated as required.", snippet: snippetAround(text, adv.index ?? 0), effect: "fail" });
  }

  // --- Degree ---
  const dm = lower.match(/(bachelor'?s?|bs|b\.s\.|ba|degree) (degree )?in (computer science|cs|software engineering|computer engineering|related)/);
  if (dm) {
    const hasCs = profile.candidate.education.some((e) => /computer science|software|computer engineering/i.test(e.field));
    ev.push({ rule: "degree", detail: hasCs ? "CS-related degree requirement met." : "CS-related degree requested; not in profile.", snippet: snippetAround(text, dm.index ?? 0), effect: hasCs ? "pass" : "unknown" });
  }

  // --- Work authorization / citizenship / clearance ---
  const noSponsor = text.match(/(not (be )?(able to )?(provide|offer|sponsor)|unable to (provide|offer|sponsor)|does not (provide|offer)|without (the )?(need|requirement) (for|of) (current or future )?(visa )?sponsorship|no (visa )?sponsorship|sponsorship (is )?not (available|provided))/i);
  if (noSponsor) {
    const need = wa.needs_sponsorship_now === true || wa.needs_sponsorship_future === true;
    const unknown = wa.needs_sponsorship_now === "unknown" && wa.needs_sponsorship_future === "unknown";
    ev.push({ rule: "sponsorship", detail: need ? "No visa sponsorship offered; your profile says you need sponsorship." : unknown ? "No visa sponsorship offered; your sponsorship status is not set in your profile." : "No sponsorship offered; not needed per profile.", snippet: snippetAround(text, noSponsor.index ?? 0), effect: need ? "fail" : unknown ? "unknown" : "pass" });
  }
  const citizen = text.match(/(u\.?s\.? citizen(ship)? (is )?(required|only)|must be (a )?u\.?s\.? citizen|us citizens only)/i);
  if (citizen) {
    const e = wa.us_citizen === true ? "pass" : wa.us_citizen === false ? "fail" : "unknown";
    ev.push({ rule: "citizenship", detail: e === "unknown" ? "U.S. citizenship required; citizenship not set in your profile." : e === "pass" ? "U.S. citizenship requirement met." : "Requires U.S. citizenship.", snippet: snippetAround(text, citizen.index ?? 0), effect: e });
  }
  const clearance = text.match(/(active (secret|top secret|ts\/sci|ts)|(secret|top secret|ts\/sci) (security )?clearance (is )?required|must (have|hold|possess) (an? )?(active )?(security )?clearance|ability to obtain (and maintain )?(a |an )?(u\.?s\.? )?(government |security )?clearance)/i);
  if (clearance) {
    const needActive = /active|required|must (have|hold|possess)/i.test(clearance[0]);
    const have = profile.work_authorization.security_clearance;
    const effect = have === "active" ? "pass" : needActive && have === "none" ? "fail" : "unknown";
    ev.push({ rule: "clearance", detail: needActive ? "Security clearance required." : "Must be able to obtain a security clearance (typically requires U.S. citizenship).", snippet: snippetAround(text, clearance.index ?? 0), effect });
  }

  // --- Classification ---
  const fails = ev.filter((e) => e.effect === "fail");
  const unknowns = ev.filter((e) => e.effect === "unknown");
  const stretch = ev.some((e) => e.effect === "stretch");
  let eligibility: Eligibility;
  if (fails.length) eligibility = "ineligible";
  else if (unknowns.some((u) => ["sponsorship", "citizenship", "clearance", "enrollment", "graduation_window"].includes(u.rule))) eligibility = "uncertain";
  else if (stretch) eligibility = "stretch";
  else if (description && ev.some((e) => e.rule === "experience" && e.effect === "pass") && !unknowns.length) eligibility = "eligible";
  else eligibility = "likely_eligible";
  return { eligibility, evidence: ev, experience: exp };
}
