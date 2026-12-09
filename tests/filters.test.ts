import { describe, expect, it } from "vitest";
import { classifyLocations, classifyOne, titleSuggestsNonUs } from "../src/core/location.js";
import { roleTier, seniority, isInternship } from "../src/core/roles.js";
import { assessEligibility, parseExperience } from "../src/core/eligibility.js";
import { assess, isCandidate } from "../src/core/assess.js";
import { matchSkills } from "../src/core/skills.js";
import { classify } from "../src/core/classify.js";
import { loadClassification } from "../src/config/load.js";
import { job, testConfig, testProfile } from "./helpers.js";

const cfg = testConfig();
const ctx = { profile: cfg.profile.profile, scoring: cfg.scoring, classification: cfg.classification, now: new Date("2026-12-09T12:00:00Z") };
const elig = (title: string, desc: string, p = testProfile()) => assessEligibility(p, title, desc, { isInternship: isInternship(title), locationClass: "nyc", seniority: seniority(title) });

describe("location", () => {
  it("classifies NYC, NJ, remote US, other US", () => {
    expect(classifyOne("New York, NY")).toBe("nyc");
    expect(classifyOne("Brooklyn, New York")).toBe("nyc");
    expect(classifyOne("Jersey City, NJ")).toBe("nj");
    expect(classifyOne("Austin, TX")).toBe("us");
    expect(classifyLocations(["Remote - US"], "remote")).toBe("remote_us");
  });
  it("rejects non-US including region,country-code forms that look like US states", () => {
    expect(classifyOne("London, UK")).toBe("non_us");
    expect(classifyOne("Gurgaon, HR, IN")).toBe("non_us");
    expect(classifyOne("Baumholder, DE")).toBe("non_us");
    expect(titleSuggestsNonUs("Software Engineer - Hyderabad")).toBe(true);
  });
  it("does not misread Indiana / Delaware as foreign (false negative guard)", () => {
    expect(classifyOne("Indianapolis, IN")).toBe("us");
    expect(classifyOne("Wilmington, DE")).toBe("us");
  });
  it("keeps multi-location jobs that include a US site", () => {
    expect(classifyLocations(["London, UK", "New York, NY"], "onsite")).toBe("nyc");
  });
  it("unknown location is unknown, not excluded", () => {
    expect(classifyLocations([], "unknown")).toBe("unknown");
    expect(isCandidate({ title: "Software Engineer", locations: [], remote_type: "unknown" })).toBe(true);
  });
});

describe("roles", () => {
  it("recognizes a broad early-career role list (false-negative guard)", () => {
    for (const t of ["Software Engineer I", "Associate Software Developer", "Backend Engineer, New Grad", "Data Engineer", "QA Automation Engineer", "Site Reliability Engineer", "Machine Learning Engineer", "Full Stack Developer", "Software Development Engineer in Test", "Technology Analyst Program", "Solutions Engineer", "Quantitative Developer"])
      expect(roleTier(t), t).not.toBe("irrelevant");
  });
  it("rejects non-technical roles (false-positive guard)", () => {
    for (const t of ["Account Executive", "Registered Nurse", "Graduate Engineer Trainee - Civil", "Recruiter", "Inventory Cost Accounting Manager"]) expect(roleTier(t), t).toBe("irrelevant");
  });
  it("seniority", () => {
    expect(seniority("Senior Software Engineer")).toBe("senior");
    expect(seniority("Staff Engineer")).toBe("senior");
    expect(seniority("Software Engineer, New Grad")).toBe("entry");
    expect(seniority("Research Fellow, ML")).not.toBe("senior");
  });
});

describe("experience parsing", () => {
  it("separates required from preferred", () => {
    const r = parseExperience("Requirements: Bachelor's degree. Preferred qualifications: 3+ years of experience with Go.");
    expect(r.required).not.toBe(true);
  });
  it("parses required ranges", () => {
    const r = parseExperience("Minimum qualifications: 2+ years of professional software development experience.");
    expect(r.min_years).toBe(2);
    expect(r.required).toBe(true);
  });
  it("missing info is unknown, not a failure", () => {
    expect(parseExperience("").required).toBe("unknown");
  });
});

describe("eligibility", () => {
  it("new grad with no blockers is eligible or likely eligible", () => {
    expect(["eligible", "likely_eligible"]).toContain(elig("Software Engineer, New Grad", "Bachelor's degree in Computer Science. 0-2 years of experience.").eligibility);
  });
  it("unknown work authorization + sponsorship statement => uncertain, NOT ineligible", () => {
    const r = elig("Software Engineer", "We are unable to sponsor visas. Must be authorized to work in the US.");
    expect(r.eligibility).not.toBe("ineligible");
    expect(r.evidence.some((e) => e.effect === "unknown")).toBe(true);
  });
  it("citizenship required with unknown citizenship is uncertain", () => {
    expect(elig("Software Engineer", "US citizenship is required.").eligibility).not.toBe("ineligible");
  });
  it("3 years required is a stretch, not excluded", () => {
    expect(elig("Software Engineer", "Requirements: 3+ years of professional software engineering experience.").eligibility).toBe("stretch");
  });
  it("7+ years required is ineligible", () => {
    expect(elig("Software Engineer", "Requirements: 7+ years of professional software engineering experience.").eligibility).toBe("ineligible");
  });
  it("currently-enrolled requirement fails for a graduate", () => {
    expect(elig("Software Engineering Intern", "Must be currently enrolled in a degree program and returning to school after the internship.").eligibility).toBe("ineligible");
  });
  it("PhD program titles fail; PhD 'preferred' does not", () => {
    expect(elig("PhD Software Engineer Program", "").eligibility).toBe("ineligible");
    expect(elig("Software Engineer", "Preferred: PhD in Computer Science.").eligibility).not.toBe("ineligible");
  });
  it("profile with confirmed authorization passes sponsorship rule", () => {
    const p = testProfile({ work_authorization: { us_work_authorized: true, needs_sponsorship_now: false, needs_sponsorship_future: false, us_citizen: "unknown", security_clearance: "unknown" } } as never);
    const r = elig("Software Engineer", "We are unable to sponsor visas.", p);
    expect(r.evidence.find((e) => /sponsor/i.test(e.rule))?.effect).toBe("pass");
  });
});

describe("assessment & priority", () => {
  it("strong new-grad NYC job is P0/P1", () => {
    const a = assess(job({ employer_posted_at: "2026-12-09T08:00:00Z" }), ctx);
    expect(["P0", "P1"]).toContain(a.priority);
  });
  it("senior roles are Excluded but irrelevant/senior never block other jobs", () => {
    expect(assess(job({ title: "Senior Staff Software Engineer" }), ctx).priority).toBe("Excluded");
  });
  it("stretch jobs stay alertable/stored (not Excluded)", () => {
    const a = assess(job({ description: "Requirements: 3+ years of software engineering experience." }), ctx);
    expect(a.priority).not.toBe("Excluded");
  });
  it("uncertain jobs are retained for review (not Excluded)", () => {
    const a = assess(job({ description: "Must be a US citizen. Active secret clearance required." }), ctx);
    expect(a.priority).not.toBe("Excluded");
  });
  it("internships are capped at P2", () => {
    const a = assess(job({ title: "Software Engineering Intern, Summer 2027" }), ctx);
    expect(["P2", "P3", "Excluded"]).toContain(a.priority);
  });
  it("non-US job is not a candidate", () => {
    expect(isCandidate({ title: "Software Engineer", locations: ["Toronto, ON, Canada"], remote_type: "onsite" })).toBe(false);
  });
});

describe("skills", () => {
  it("matches only verified profile skills and lists missing required ones", () => {
    const m = matchSkills(testProfile(), "Backend Engineer", "Requirements: Python, Kubernetes and Go. Nice to have: React.");
    expect(m.matched).toContain("python");
    expect(m.matched).not.toContain("kubernetes");
    expect(m.missing_required).toEqual(expect.arrayContaining(["kubernetes"]));
  });
  it("never infers skills from degree when profile has none verified", () => {
    const m = matchSkills(testProfile({ skills: { verified: [], learning: [] } } as never), "Software Engineer", "Requirements: Java.");
    expect(m.matched).toEqual([]);
  });
  it("identifies relevant confirmed projects", () => {
    const m = matchSkills(testProfile(), "Backend Engineer", "Build APIs with Python and PostgreSQL in healthcare.");
    expect(m.relevant_projects.map((p) => p.name)).toContain("Demo API");
  });
});

describe("industry classification", () => {
  const c = loadClassification();
  it("big tech, fintech, healthtech, override", () => {
    expect(classify(c, { company: "Google", title: "SWE" }).category).toBe("big_tech");
    expect(classify(c, { company: "Jane Street", title: "SWE" }).category).toBe("fintech");
    expect(classify(c, { company: "Capital One", title: "SWE" }).category).toBe("fintech");
  });
  it("description mentions only add tags, never the primary category", () => {
    const r = classify(c, { company: "Acme Robotics", title: "SWE", description: "We build software for hospitals and banks." });
    expect(r.category).not.toBe("healthtech");
  });
});

describe("live false positives (2026-12-09 review)", () => {
  it("trades/clinical/physical-engineering titles are irrelevant", () => {
    for (const t of ["Maintenance Apprentice - The Terraces", "Plumbing Installer Apprentice", "Chemotherapy Prep Technician Apprentice - Full Time", "CNC Programmer", "Mechanical Test Engineer I", "EHS  Engineer (Data Centers)", "Application Engineer I - Chillers", "Associate Product Developer - Indoor Heated", "Department Administrator, Software Engineering", "Hardware Systems Engineer, Thermal", "Power Validation Engineer New Grad"])
      expect(roleTier(t), t).toBe("irrelevant");
  });
  it("software apprenticeships and software roles with physical-domain words stay relevant", () => {
    for (const t of ["Software Engineering Apprentice", "IT Apprentice", "Software Engineer (Thermal & Fluid Analysis)", "Embedded Software Engineer, Platform", "Junior Salesforce Platform Engineer"])
      expect(roleTier(t), t).not.toBe("irrelevant");
  });
  it("level-3 / SME titles are senior; level II stays junior_mid (stretch, kept)", () => {
    expect(seniority("Software Engineer 3, Billing Platform")).toBe("senior");
    expect(seniority("Software Development Engineer 3")).toBe("senior");
    expect(seniority("Systems Engineer - SME")).toBe("senior");
    expect(seniority("Senio Software Engineer")).toBe("senior");
    expect(seniority("Software Engineer II")).toBe("junior_mid");
  });
  it("Bangkok is non-US; Puerto Rico is US", () => {
    expect(isCandidate({ title: "Salesforce Developer (Bangkok based, relocation provided)", locations: [], remote_type: "unknown" })).toBe(false);
    expect(classifyOne("San Juan, Puerto Rico")).not.toBe("non_us");
  });
});
