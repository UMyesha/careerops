import { describe, expect, it } from "vitest";
import { runPoll, applyDynamicTiers, isDue, type PlannedSource } from "../src/core/pipeline.js";
import { deliverOutbox, enqueue, type Sender } from "../src/notify/discord.js";
import { feedSource, job, memDb, result, testConfig } from "./helpers.js";
import type { AdapterResult, NormalizedJob } from "../src/core/types.js";

const NOW = new Date("2026-12-09T15:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function harness() {
  const cfg = testConfig({
    sources: [feedSource("feed-a", { important: true }), feedSource("feed-b"), feedSource("restricted", { permission: "unclear", enabled: false })],
  });
  const data: Record<string, AdapterResult | Error> = {};
  const fetched: string[] = [];
  const run = async (db: Awaited<ReturnType<typeof memDb>>, at = NOW) =>
    runPoll(db, cfg, {
      trigger: "test",
      now: at,
      forceAll: true,
      offline: true,
      fetchOverride: async (s) => {
        fetched.push(s.key);
        const d = data[s.key];
        if (!d) return result([], "empty");
        if (d instanceof Error) throw d;
        return d;
      },
    });
  return { cfg, data, fetched, run };
}

const count = async (db: Awaited<ReturnType<typeof memDb>>, sql: string) => Number((await db.execute(sql)).rows[0].c);

describe("poll pipeline (end-to-end on in-memory DB)", () => {
  it("baseline, cross-source dedup, idempotency, separate requisitions, failures, lifecycle", async () => {
    const db = await memDb();
    const h = harness();
    const recent = job({ source_key: "feed-a", url: "https://boards.greenhouse.io/acme/jobs/5001", employer_posted_at: hoursAgo(3) });
    const old = job({ source_key: "feed-a", title: "Backend Engineer I", url: "https://boards.greenhouse.io/acme/jobs/5002", employer_posted_at: hoursAgo(24 * 10) });
    const dupOfRecent: NormalizedJob = { ...recent, source_key: "feed-b", source_job_id: "b-1", url: "https://boards.greenhouse.io/acme/jobs/5001?gh_src=feedb" };
    h.data["feed-a"] = result([recent, old], "a1");
    h.data["feed-b"] = result([dupOfRecent], "b1");

    // Run 1 = system baseline
    const r1 = await h.run(db);
    expect(h.fetched).not.toContain("restricted"); // unclear-permission source never fetched
    expect(await count(db, "SELECT COUNT(*) c FROM jobs")).toBe(2); // duplicate collapsed
    expect(r1.dups_confirmed).toBe(1);
    expect(await count(db, "SELECT COUNT(*) c FROM job_sources")).toBe(3); // provenance kept for both sources
    // only the recent, verified-date, high-priority job alerts on the first run; the old one is baseline-suppressed
    const pending1 = await count(db, "SELECT COUNT(*) c FROM notifications WHERE status = 'pending' AND job_id IS NOT NULL");
    expect(pending1).toBeLessThanOrEqual(1);
    expect(r1.baseline_suppressed).toBeGreaterThanOrEqual(1);

    // Run 2: identical data => no new jobs, no new alerts
    const before = await count(db, "SELECT COUNT(*) c FROM notifications");
    const r2 = await h.run(db, new Date(NOW.getTime() + 600_000));
    expect(r2.jobs_new).toBe(0);
    expect(await count(db, "SELECT COUNT(*) c FROM notifications")).toBe(before);

    // Run 3: same company + same title but a DIFFERENT requisition => stored separately, never merged
    const sibling = job({ source_key: "feed-a", url: "https://boards.greenhouse.io/acme/jobs/5003", employer_posted_at: hoursAgo(1) });
    h.data["feed-a"] = result([recent, old, sibling], "a2");
    const r3 = await h.run(db, new Date(NOW.getTime() + 1_200_000));
    expect(r3.jobs_new).toBe(1);
    expect(await count(db, "SELECT COUNT(*) c FROM jobs")).toBe(3);
    expect(await count(db, "SELECT COUNT(*) c FROM notifications WHERE job_id IS NOT NULL")).toBeGreaterThan(pending1); // genuinely new job alerts post-baseline

    // Run 4: feed-a fails => nothing is closed
    h.data["feed-a"] = new Error("HTTP 503");
    const r4 = await h.run(db, new Date(NOW.getTime() + 1_800_000));
    expect(r4.sources_failed).toBe(1);
    expect(await count(db, "SELECT COUNT(*) c FROM jobs WHERE status != 'open'")).toBe(0);
    expect(await count(db, "SELECT consecutive_failures c FROM sources WHERE key = 'feed-a'")).toBe(1);

    // Run 5: feed-a recovers without `old`; `recent` is still listed by feed-b => only `old` is removed
    h.data["feed-a"] = result([recent, sibling], "a3");
    await h.run(db, new Date(NOW.getTime() + 2_400_000));
    expect(await count(db, "SELECT COUNT(*) c FROM jobs WHERE status = 'removed_upstream'")).toBe(1);
    expect(await count(db, "SELECT COUNT(*) c FROM jobs WHERE status = 'open'")).toBe(2);
  });

  it("stores lower-priority relevant jobs even when they do not alert", async () => {
    const db = await memDb();
    const h = harness();
    h.data["feed-a"] = result([job({ source_key: "feed-a", title: "Software Engineer", description: "Requirements: 4+ years of professional experience.", locations: ["Austin, TX"] })], "x");
    await h.run(db);
    expect(await count(db, "SELECT COUNT(*) c FROM jobs")).toBe(1);
  });

  it("drops irrelevant and non-US listings from storage", async () => {
    const db = await memDb();
    const h = harness();
    h.data["feed-a"] = result([job({ source_key: "feed-a", title: "Account Executive" }), job({ source_key: "feed-a", locations: ["London, UK"] })], "y");
    await h.run(db);
    expect(await count(db, "SELECT COUNT(*) c FROM jobs")).toBe(0);
  });
});

describe("outbox delivery", () => {
  const hooks = { "priority-jobs": "https://discord.com/api/webhooks/1/x", "system-status": "https://discord.com/api/webhooks/2/y" };

  it("dedupes, retries transient failures, and records sends", async () => {
    const db = await memDb();
    expect(await enqueue(db, { dedupeKey: "job:J1:new", channel: "priority-jobs", payload: { content: "a" } })).toBe(true);
    expect(await enqueue(db, { dedupeKey: "job:J1:new", channel: "priority-jobs", payload: { content: "a" } })).toBe(false);
    let calls = 0;
    const flaky: Sender = { send: async () => (++calls === 1 ? { ok: false, error: "network: TypeError" } : { ok: true, messageId: "m1" }) };
    const s1 = await deliverOutbox(db, hooks, flaky, { limit: 10 });
    expect(s1.failed).toBe(1);
    const s2 = await deliverOutbox(db, hooks, flaky, { limit: 10 });
    expect(s2.sent).toBe(1);
    const s3 = await deliverOutbox(db, hooks, flaky, { limit: 10 });
    expect(s3.sent + s3.failed).toBe(0); // never re-sent once delivered
  });

  it("honors 429 retry-after", async () => {
    const db = await memDb();
    await enqueue(db, { dedupeKey: "k429", channel: "priority-jobs", payload: { content: "a" } });
    let calls = 0;
    const limited: Sender = { send: async () => (++calls === 1 ? { ok: false, error: "rate limited", retryAfterMs: 10 } : { ok: true }) };
    expect((await deliverOutbox(db, hooks, limited, { limit: 5 })).sent).toBe(1);
    expect(calls).toBe(2);
  });

  it("permanent errors stop retrying; crashed 'sending' rows are resent once, labeled", async () => {
    const db = await memDb();
    await enqueue(db, { dedupeKey: "perm", channel: "priority-jobs", payload: { content: "a" } });
    await deliverOutbox(db, hooks, { send: async () => ({ ok: false, error: "HTTP 404", permanent: true }) }, { limit: 5 });
    expect(String((await db.execute("SELECT status FROM notifications WHERE dedupe_key='perm'")).rows[0].status)).toBe("dead");

    await enqueue(db, { dedupeKey: "crash", channel: "priority-jobs", payload: { embeds: [{ title: "Job" }] } });
    await db.execute("UPDATE notifications SET status='sending', sending_at='2000-01-01T00:00:00Z' WHERE dedupe_key='crash'");
    const seen: unknown[] = [];
    await deliverOutbox(db, hooks, { send: async (_u, p) => (seen.push(p), { ok: true }) }, { limit: 5 });
    expect(JSON.stringify(seen[0])).toContain("retry");
  });

  it("missing webhook keeps the alert pending (no loss)", async () => {
    const db = await memDb();
    await enqueue(db, { dedupeKey: "nohook", channel: "system-status", payload: { content: "a" } });
    const s = await deliverOutbox(db, {}, { send: async () => ({ ok: true }) }, { limit: 5 });
    expect(s.skipped_no_webhook).toBe(1);
    expect(String((await db.execute("SELECT status FROM notifications")).rows[0].status)).toBe("pending");
  });
});

describe("polling tiers", () => {
  const cfg = testConfig();
  const ats = (key: string, priority: "high" | "normal" | "low" | "dormant", cats = ["other_tech"]): PlannedSource => ({
    key, kind: "ats", name: key, important: false, interval: cfg.scoring.polling.tier_minutes[priority],
    employer: { name: key, ats: "greenhouse", token: key, categories: cats as never, priority, tags: [] },
  });

  it("promotes boards with recent relevant hiring and backs off failing ones", () => {
    const now = new Date("2026-12-09T00:00:00Z");
    const planned = [ats("busy", "low"), ats("quiet", "normal"), ats("broken", "high"), ats("fin-dormant", "dormant", ["fintech"])];
    const state = new Map([
      ["busy", { consecutive_failures: 0, last_new_job_at: "2026-12-07T00:00:00Z", relevant_listings: 8 }],
      ["quiet", { consecutive_failures: 0, last_new_job_at: null, relevant_listings: 0 }],
      ["broken", { consecutive_failures: 3, last_new_job_at: null, relevant_listings: 0 }],
    ]);
    applyDynamicTiers(planned, state, cfg, now);
    const by = Object.fromEntries(planned.map((p) => [p.key, p.interval]));
    expect(by.busy).toBe(10);
    expect(by.quiet).toBe(20); // configured tier kept (no demotion below configured)
    expect(by.broken).toBe(80); // 10 * 2^3 backoff
    expect(by["fin-dormant"]).toBeLessThan(360); // target-industry dormant boards checked more often
  });

  it("stretches tiers when expected load exceeds the per-run budget", () => {
    const c2 = testConfig();
    c2.scoring.polling.max_fetches_per_run = 50;
    const planned = Array.from({ length: 200 }, (_, i) => ats(`b${i}`, "normal"));
    applyDynamicTiers(planned, new Map(), c2, new Date());
    const load = planned.reduce((a, p) => a + 10 / p.interval, 0);
    expect(load).toBeLessThanOrEqual(51);
  });

  it("staggers sources across slots but never skips a whole interval", () => {
    const t0 = new Date("2026-12-09T00:03:00Z");
    let due = 0;
    for (let k = 0; k < 6; k++) if (isDue("x", 60, new Date(t0.getTime() + (k + 1) * 600_000), new Date(t0.getTime() + k * 600_000))) due++;
    expect(due).toBe(1);
  });
});
