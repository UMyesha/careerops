import { loadAll } from "../config/load.js";
import { openDb, migrate, dbStats } from "../db/client.js";
import { demoteLateAlerts, runPoll, SOURCE_ATTRIBUTION } from "../core/pipeline.js";
import { buildDigests, deliverOutbox, discordSender, dryRunSender, enqueue, expireStale, parseWebhooks, pingHealthcheck, ALERT_TTL_HOURS } from "../notify/discord.js";
import { buildStatusMessage } from "../notify/format.js";
import { log } from "../core/log.js";
import { rescoreIfChanged } from "../core/rescore.js";
import { runOpportunitiesIfDue } from "../core/opportunities.js";
import { httpStats } from "../core/http.js";
import { flags, loadDotenv } from "./args.js";

/**
 * One polling cycle: fetch due sources -> normalize -> dedupe -> assess -> enqueue alerts -> deliver.
 * Usage: npm run poll -- [--dry-run] [--force] [--offline] [--only=key1,key2] [--db=file:./data/x.db] [--trigger=schedule]
 */
async function main() {
  loadDotenv();
  // In GitHub Actions without a configured database, do nothing (avoids polling into a throwaway runner DB before setup).
  if (process.env.GITHUB_ACTIONS === "true" && !process.env.DATABASE_URL) {
    console.log(JSON.stringify({ event: "not_configured", detail: "DATABASE_URL secret not set; skipping" }));
    return;
  }
  const f = flags();
  const dryRun = !!f["dry-run"];
  const cfg = loadAll();
  for (const s of cfg.sources) if (s.attribution) SOURCE_ATTRIBUTION.set(s.key, s.attribution);
  const db = openDb(typeof f.db === "string" ? f.db : undefined);
  await migrate(db);
  const hc = dryRun ? undefined : process.env.HEALTHCHECK_PING_URL;
  await pingHealthcheck(hc, "/start");
  const started = Date.now();
  try {
    const summary = await runPoll(db, cfg, {
      trigger: typeof f.trigger === "string" ? f.trigger : dryRun ? "manual-dry-run" : "manual",
      forceAll: !!f.force,
      offline: !!f.offline,
      onlySources: typeof f.only === "string" ? f.only.split(",") : undefined,
      noDeadline: !!f["no-deadline"] && process.env.GITHUB_ACTIONS !== "true",
    });
    // Profile/config/rule changes: re-assess stored open jobs once (no duplicate alerts; see rescore.ts).
    const rescored = f["no-rescore"] ? undefined : await rescoreIfChanged(db, cfg);
    // Twice-daily alternative-opportunity digest (8 AM / 6 PM ET): runs here if its slot is due and unclaimed.
    const opps = f["no-opportunities"] ? undefined : await runOpportunitiesIfDue(db).catch((e) => (log.warn("opportunities_failed", { error: String((e as Error)?.name ?? "Error") }), undefined));
    const expired = await expireStale(db);
    if (expired > 0)
      await enqueue(db, { dedupeKey: `status:expired:${summary.runId}`, channel: "system-status", payload: buildStatusMessage("⏳ Stale alerts expired", [`${expired} alert(s) were not delivered within ${ALERT_TTL_HOURS} h (scheduler gap) and were expired instead of sent late.`, "They remain browsable: npm run export."]) });
    const late = await demoteLateAlerts(db, cfg);
    const digests = await buildDigests(db);
    const hooks = parseWebhooks(process.env.DISCORD_WEBHOOKS_JSON);
    const delivery = await deliverOutbox(db, hooks, dryRun ? dryRunSender : discordSender, { limit: cfg.scoring.alerts.max_alerts_per_run, dryRun });
    const http = Object.values(httpStats).reduce((a, h) => ({ requests: a.requests + h.requests, bytes: a.bytes + h.bytes, throttled: a.throttled + h.throttled }), { requests: 0, bytes: 0, throttled: 0 });
    await db.execute({
      sql: `UPDATE runs SET http_requests = ?, http_bytes = ?, http_throttled = ?, db_writes_est = ?, alerts_sent = ?, alerts_failed = ? WHERE id = ?`,
      args: [http.requests, http.bytes, http.throttled, dbStats.rows_written, delivery.sent, delivery.failed, summary.runId],
    });
    // Aggregate-only log line (safe for public Actions logs).
    const perStatus: Record<string, number> = {};
    for (const v of Object.values(summary.per_source)) perStatus[v.status] = (perStatus[v.status] ?? 0) + 1;
    log.info("poll_complete", {
      run: summary.runId,
      status: summary.status,
      profile: cfg.profile.origin,
      sources_due: summary.sources_due,
      sources_ok: summary.sources_ok,
      sources_failed: summary.sources_failed,
      not_modified: summary.sources_not_modified,
      unchanged: summary.sources_unchanged,
      deferred: summary.sources_deferred,
      relevant_seen: summary.jobs_seen_relevant,
      new_jobs: summary.jobs_new,
      updated: summary.jobs_updated,
      removed: summary.jobs_removed,
      dups_confirmed: summary.dups_confirmed,
      dups_potential: summary.dups_potential,
      alerts_enqueued: summary.alerts_enqueued,
      baseline_suppressed: summary.baseline_suppressed,
      rescored_changed: rescored?.changed ?? 0,
      rescore_upgrade_alerts: rescored?.upgrade_alerts ?? 0,
      opportunities_slot_ran: opps?.ran ?? false,
      expired_alerts: expired,
      late_to_digest: late,
      digests_built: digests,
      delivered: delivery.sent,
      delivery_failed: delivery.failed,
      awaiting_webhook: delivery.skipped_no_webhook,
      source_status: perStatus,
      http_requests: http.requests,
      http_mb: Math.round(http.bytes / 1e5) / 10,
      http_throttled: http.throttled,
      db_rows_written: dbStats.rows_written,
      db_rows_returned: dbStats.rows_returned,
      ms: Date.now() - started,
    });
    if (f.verbose) {
      // Local-only diagnostics (never use --verbose in CI: may include source error text).
      for (const [k, v] of Object.entries(summary.per_source)) console.log(k.padEnd(45), JSON.stringify(v));
    }
    await pingHealthcheck(hc, summary.status === "failed" ? "/fail" : "", `status=${summary.status} ok=${summary.sources_ok} failed=${summary.sources_failed} new=${summary.jobs_new}`);
    if (summary.status === "failed") process.exitCode = 1;
  } catch (e) {
    log.error("poll_crashed", { error: String((e as Error)?.name ?? "Error") });
    console.error((e as Error)?.stack?.replace(/https?:\/\/\S+/g, "[url]"));
    await pingHealthcheck(hc, "/fail", "crashed");
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

main();
