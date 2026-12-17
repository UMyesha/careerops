import { loadAll } from "../config/load.js";
import { openDb, migrate, setMetaStmt } from "../db/client.js";
import { assessFingerprint, rescoreOpenJobs } from "../core/rescore.js";
import { flags, loadDotenv } from "./args.js";
import { recordProcessUsage } from "../core/budget.js";

/**
 * Re-assess all open jobs with the current profile/config (also runs automatically inside poll when they change).
 * Usage: npm run rescore -- [--no-notify] [--db=file:./data/x.db]
 * Never sends a second alert for a job: only never-notified, recent jobs that newly qualify get one (capped).
 */
async function main() {
  loadDotenv();
  const f = flags();
  const cfg = loadAll();
  const db = openDb(typeof f.db === "string" ? f.db : undefined);
  await migrate(db);
  try {
    const r = await rescoreOpenJobs(db, cfg, { notifyUpgrades: !f["no-notify"] });
    await db.execute(setMetaStmt("assess_fingerprint", assessFingerprint(cfg)));
    console.log(`rescored ${r.scanned} open jobs: ${r.changed} changed (${r.promoted} up, ${r.demoted} down), ${r.upgrade_alerts} upgrade alert(s) queued, ${Math.round(r.ms / 1000)} s`);
    await recordProcessUsage(db, new Date(), false);
  } finally {
    db.close();
  }
}

main();
