import { describe, expect, it } from "vitest";
import { decideBudget, getUsage, recordProcessUsage } from "../src/core/budget.js";
import { runPoll } from "../src/core/pipeline.js";
import { dbStats } from "../src/db/client.js";
import { feedSource, job, memDb, result, testConfig } from "./helpers.js";

const cfg = testConfig();

describe("free-tier budget", () => {
  const mid = new Date("2027-01-16T00:00:00Z"); // half the month left (~2,232 ten-minute runs)
  it("normal when the projection is under 60% of 10 M writes", () => {
    expect(decideBudget({ writes: 1_000_000, reads: 1e6, runs: 2_200 }, cfg.scoring, mid).economy).toBe(0); // ~455/run → ~2 M
  });
  it("economy 1 when the projection passes the soft limit", () => {
    const d = decideBudget({ writes: 4_000_000, reads: 1e6, runs: 2_200 }, cfg.scoring, mid); // ~1,818/run → ~8 M
    expect(d.economy).toBe(1);
    expect(d.projected_writes).toBeGreaterThan(6_000_000);
  });
  it("economy 2 when month-to-date passes the hard limit", () => {
    expect(decideBudget({ writes: 8_600_000, reads: 1e6, runs: 2_200 }, cfg.scoring, mid).economy).toBe(2);
  });
  it("read scans count with the safety multiplier", () => {
    expect(decideBudget({ writes: 10_000, reads: 60_000_000, runs: 2_200 }, cfg.scoring, mid).economy).toBe(1);
  });
  it("usage accumulates per month in one meta row", async () => {
    const db = await memDb();
    await recordProcessUsage(db, mid);
    await recordProcessUsage(db, mid, false);
    const u = await getUsage(db, mid);
    expect(u.runs).toBe(1);
    expect(u.writes).toBeGreaterThan(0);
    expect((await getUsage(db, new Date("2027-02-01T00:00:00Z"))).writes).toBe(0);
  });
});

describe("write minimization", () => {
  it("edits to irrelevant listings do not reprocess the source or rewrite its row", async () => {
    const c = testConfig({ sources: [feedSource("feed-a")] });
    const db = await memDb();
    const rel = job({ source_key: "feed-a", source_job_id: "rel-1", title: "Software Engineer, New Grad" });
    const irr = (desc: string) => job({ source_key: "feed-a", source_job_id: "irr-1", title: "Registered Nurse", description: desc });
    const at = (m: number) => new Date(Date.UTC(2027, 0, 10, 12, m));
    await runPoll(db, c, { trigger: "t", now: at(0), forceAll: true, offline: true, fetchOverride: async () => result([rel, irr("v1")], "a") });
    // only the irrelevant listing changes (adapter hash differs); the first such run may record a status transition once
    await runPoll(db, c, { trigger: "t", now: at(5), forceAll: true, offline: true, fetchOverride: async () => result([rel, irr("v1b")], "a2") });
    const before = dbStats.writes_by_table.sources ?? 0;
    const s2 = await runPoll(db, c, { trigger: "t", now: at(10), forceAll: true, offline: true, fetchOverride: async () => result([rel, irr("v2")], "b") });
    expect(s2.sources_unchanged).toBe(1);
    expect((dbStats.writes_by_table.sources ?? 0) - before).toBe(0);
    // a relevant change is still processed
    const rel2 = { ...rel, title: "Software Engineer I, New Grad" };
    const s3 = await runPoll(db, c, { trigger: "t", now: at(20), forceAll: true, offline: true, fetchOverride: async () => result([rel2, irr("v2")], "c") });
    expect(s3.sources_unchanged).toBe(0);
    expect(s3.jobs_updated).toBe(1);
  });

  it("economy 2 polls only feeds and the high tier", async () => {
    const c = testConfig({ sources: [feedSource("feed-a")] });
    const db = await memDb();
    const s = await runPoll(db, c, { trigger: "t", forceAll: true, offline: true, economy: 2, fetchOverride: async () => result([], "x") });
    expect(s.sources_due).toBe(1); // the feed is still polled
  });
});
