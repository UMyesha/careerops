import { describe, expect, it } from "vitest";
import { roleTier } from "../src/core/roles.js";
import { assess } from "../src/core/assess.js";
import { isIndividualAlert, runPoll } from "../src/core/pipeline.js";
import { buildDigests, deliverOutbox, enqueue, expireStale, type Sender } from "../src/notify/discord.js";
import { rescoreOpenJobs, rescoreIfChanged } from "../src/core/rescore.js";
import { feedSource, job, memDb, result, testConfig, testProfile } from "./helpers.js";

const NOW = new Date("2026-12-17T15:00:00Z");

describe("role filter — production false positives (2026-12-17 review)", () => {
  it.each([
    "New Grad 2027: ASIC Design Engineer",
    "PCB Design EDA and AI Engineer - New College Graduate 2027",
    "New Grad 2027: Design Verification Engineer",
    "3D Heterogeneous Integration Engineer (2026 New College Graduate)",
    "Fluid Systems Engineer",
    "Winter/Spring 2027 Optical Engineering Fellow",
    "Associate Project Developer, Northeast",
    "Associate Test Engineer",
    "New College Grad - Product Applications Engineer",
  ])("excludes %s", (t) => expect(roleTier(t)).toBe("irrelevant"));

  it.each([
    "Software Engineer, ASIC Tools",
    "Software Test Engineer",
    "QA Test Engineer",
    "Test Automation Engineer",
    "SDET - New Grad",
    "New Grad 2027: Software Engineer, Search Data Infra",
    "Junior Software Engineer",
    "Associate Software Engineer",
    "Systems Engineer",
    "Data Engineer",
    "Machine Learning Engineer L2",
  ])("keeps %s (no false negative)", (t) => expect(roleTier(t)).not.toBe("irrelevant"));
});

describe("incomplete profile: unlisted skills are unknown, never a penalty", () => {
  const cfg = testConfig();
  const heavy = job({ title: "Software Engineer, New Grad", description: "Requirements: Go, Kubernetes, Terraform, Rust, Kafka, gRPC. Bachelor's degree." });

  it("skills component is never below neutral and no gaps are claimed", () => {
    const empty = testProfile({ skills: { verified: [], learning: [], complete: false } });
    const a = assess(heavy, { profile: empty, scoring: cfg.scoring, classification: cfg.classification, now: NOW });
    const neutral = assess(job({ title: heavy.title, description: "Bachelor's degree." }), { profile: empty, scoring: cfg.scoring, classification: cfg.classification, now: NOW });
    expect(a.score_breakdown.skills).toBe(neutral.score_breakdown.skills);
    expect(a.skills_missing_required).toEqual([]);
    expect(a.skills_unconfirmed!.length).toBeGreaterThan(0);
  });

  it("a complete profile does report gaps and can lower the skills component", () => {
    const full = testProfile({ skills: { verified: ["python"], learning: [], complete: true } });
    const a = assess(heavy, { profile: full, scoring: cfg.scoring, classification: cfg.classification, now: NOW });
    expect(a.skills_missing_required.length).toBeGreaterThan(0);
    expect(a.skills_unconfirmed).toEqual([]);
  });

  it("matches still raise the score with an incomplete profile", () => {
    const p = testProfile({ skills: { verified: ["go", "kubernetes", "terraform"], learning: [], complete: false } });
    const none = testProfile({ skills: { verified: [], learning: [], complete: false } });
    const ctx = { scoring: cfg.scoring, classification: cfg.classification, now: NOW };
    expect(assess(heavy, { ...ctx, profile: p }).score_breakdown.skills).toBeGreaterThan(assess(heavy, { ...ctx, profile: none }).score_breakdown.skills);
  });
});

describe("delivery policy: individual alerts vs digests, stale expiry", () => {
  const cfg = testConfig();
  const base = assess(job(), { profile: cfg.profile.profile, scoring: cfg.scoring, classification: cfg.classification, now: NOW });

  it("default: P0 and P1 are individual whether or not the title says entry-level; P2 and internships go to digests", () => {
    expect(isIndividualAlert({ ...base, priority: "P0" }, cfg)).toBe(true);
    expect(isIndividualAlert({ ...base, priority: "P1", seniority: "entry" }, cfg)).toBe(true);
    expect(isIndividualAlert({ ...base, priority: "P1", seniority: "unknown", experience: { required: true } }, cfg)).toBe(true);
    expect(isIndividualAlert({ ...base, priority: "P2", seniority: "entry" }, cfg)).toBe(false);
    expect(isIndividualAlert({ ...base, priority: "P0", is_internship: true }, cfg)).toBe(false);
  });

  it("optional: require_entry_signal_for makes unlabelled P1 a digest item", () => {
    const strict = { ...cfg, scoring: { ...cfg.scoring, alerts: { ...cfg.scoring.alerts, require_entry_signal_for: ["P1"] } } } as typeof cfg;
    expect(isIndividualAlert({ ...base, priority: "P1", seniority: "unknown", experience: { required: true } }, strict)).toBe(false);
    expect(isIndividualAlert({ ...base, priority: "P1", seniority: "entry" }, strict)).toBe(true);
  });

  it("digest lines are batched after the interval, each job delivered exactly once", async () => {
    const db = await memDb();
    for (let i = 0; i < 18; i++) await enqueue(db, { dedupeKey: `job:j${i}:new`, jobId: `j${i}`, channel: "other-tech", payload: { digest: `• line ${i}` }, status: "digest" });
    expect(await buildDigests(db, new Date())).toBe(0); // too early
    const later = new Date(Date.now() + 61 * 60_000);
    expect(await buildDigests(db, later)).toBe(2); // 15 + 3
    expect(await buildDigests(db, later)).toBe(0); // idempotent
    const sent: string[] = [];
    const sender: Sender = { send: async (_u, p) => (sent.push(JSON.stringify(p)), { ok: true as const, messageId: "m" }) };
    await deliverOutbox(db, { "other-tech": "https://discord.com/api/webhooks/1/x" }, sender, { limit: 50 });
    expect(sent.length).toBe(2);
    const st = (await db.execute(`SELECT status, COUNT(*) c FROM notifications GROUP BY 1`)).rows.map((r) => `${r.status}:${r.c}`).sort();
    expect(st).toEqual(["digested:18", "sent:2"]);
  });

  it("job alerts undelivered for 72 h expire instead of being sent late; status messages are kept", async () => {
    const db = await memDb();
    await enqueue(db, { dedupeKey: "job:old:new", jobId: "old", channel: "priority-jobs", payload: {} });
    await enqueue(db, { dedupeKey: "status:x", channel: "system-status", payload: {} });
    await db.execute(`UPDATE notifications SET created_at = '2026-12-01T00:00:00Z'`);
    await enqueue(db, { dedupeKey: "job:new:new", jobId: "new", channel: "priority-jobs", payload: {} });
    expect(await expireStale(db, new Date())).toBe(1);
    const st = (await db.execute(`SELECT dedupe_key, status FROM notifications ORDER BY id`)).rows.map((r) => `${r.dedupe_key}=${r.status}`);
    expect(st).toEqual(["job:old:new=expired", "status:x=pending", "job:new:new=pending"]);
  });
});

describe("rescoring after profile/config changes", () => {
  it("updates stored assessments, alerts newly-qualifying jobs once, and never re-alerts", async () => {
    const cfg = testConfig({ sources: [feedSource("feed-a")] });
    const db = await memDb();
    const fresh = new Date(Date.now() - 2 * 3600_000).toISOString();
    const jobs = [job({ source_key: "feed-a", title: "Software Engineer", employer_posted_at: fresh }), job({ source_key: "feed-a", title: "New Grad Software Engineer", employer_posted_at: fresh })];
    await runPoll(db, cfg, { trigger: "test", forceAll: true, offline: true, fetchOverride: async () => result(jobs, "h1") });
    const notesBefore = Number((await db.execute(`SELECT COUNT(*) c FROM notifications WHERE job_id IS NOT NULL`)).rows[0].c);

    // Same config: nothing changes, nothing is enqueued.
    const same = await rescoreOpenJobs(db, cfg);
    expect(same.changed).toBe(0);
    expect(same.upgrade_alerts).toBe(0);

    // Lower the thresholds: jobs move up; only never-notified jobs may get one alert.
    const looser = { ...cfg, scoring: { ...cfg.scoring, thresholds: { P0: 1, P1: 1, P2: 1 } } } as typeof cfg;
    const r = await rescoreOpenJobs(db, looser);
    expect(r.scanned).toBe(2);
    const notesAfter = (await db.execute(`SELECT job_id, COUNT(*) c FROM notifications WHERE job_id IS NOT NULL GROUP BY job_id`)).rows;
    for (const row of notesAfter) expect(Number(row.c)).toBe(1); // at most one notification per job, ever
    expect(notesAfter.length).toBe(notesBefore + r.upgrade_alerts);

    // Running again is a no-op.
    const again = await rescoreOpenJobs(db, looser);
    expect(again.changed).toBe(0);
    expect(again.upgrade_alerts).toBe(0);
  });

  it("rescoreIfChanged runs once per fingerprint", async () => {
    const cfg = testConfig();
    const db = await memDb();
    expect(await rescoreIfChanged(db, cfg)).toBeDefined();
    expect(await rescoreIfChanged(db, cfg)).toBeUndefined();
  });
});

describe("late alerts after a scheduler gap", () => {
  it("individual alerts older than 24 h are folded into the digest, once", async () => {
    const { demoteLateAlerts } = await import("../src/core/pipeline.js");
    const cfg = testConfig({ sources: [feedSource("feed-a")] });
    const db = await memDb();
    const fresh = new Date(Date.now() - 3600_000).toISOString();
    await runPoll(db, cfg, { trigger: "test", forceAll: true, offline: true, fetchOverride: async () => result([job({ source_key: "feed-a", title: "New Grad Software Engineer", employer_posted_at: fresh })], "x") });
    await db.execute(`UPDATE notifications SET status = 'pending'`);
    const later = new Date(Date.now() + 25 * 3600_000);
    const n = await demoteLateAlerts(db, cfg, later);
    expect(n).toBeGreaterThan(0);
    expect(await demoteLateAlerts(db, cfg, later)).toBe(0);
    const st = (await db.execute(`SELECT status, COUNT(*) c FROM notifications WHERE job_id IS NOT NULL GROUP BY 1`)).rows.map((r) => `${r.status}:${r.c}`);
    expect(st).toEqual([`digest:${n}`]);
  });
});

describe("outbox ordering", () => {
  it("scheduled messages without a job go first; key prefixes restrict a delivery run", async () => {
    const { deliverOutbox, enqueue } = await import("../src/notify/discord.js");
    const db = await memDb();
    for (let i = 0; i < 5; i++) await enqueue(db, { dedupeKey: `job:j${i}:new`, jobId: `j${i}`, channel: "priority-jobs", payload: {} });
    await enqueue(db, { dedupeKey: "opps:2026-12-17T08:00:0", channel: "opportunities", payload: {} });
    const order: string[] = [];
    const hooks = { "priority-jobs": "https://discord.com/api/webhooks/1/a", deadlines: "https://discord.com/api/webhooks/2/b" };
    await deliverOutbox(db, hooks, { send: async (u) => (order.push(u), { ok: true as const }) }, { limit: 1 });
    expect(order).toEqual(["https://discord.com/api/webhooks/2/b"]); // opportunities → #deadlines fallback, sent first
    await deliverOutbox(db, hooks, { send: async () => ({ ok: true as const }) }, { limit: 10, keyPrefixes: ["opps:"] });
    expect(Number((await db.execute(`SELECT COUNT(*) c FROM notifications WHERE status = 'pending'`)).rows[0].c)).toBe(5);
  });
});
