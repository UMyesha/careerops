import { openDb, migrate } from "../db/client.js";
import { deliverOutbox, discordSender, dryRunSender, parseWebhooks } from "../notify/discord.js";
import { runOpportunitiesIfDue } from "../core/opportunities.js";
import { flags, loadDotenv } from "./args.js";
import { recordProcessUsage } from "../core/budget.js";

/**
 * Twice-daily alternative opportunity digest (8 AM / 6 PM America/New_York). Also runs inside every poll when a slot is due.
 * Usage: npm run opportunities -- [--force] [--dry-run] [--db=file:./data/x.db]
 */
async function main() {
  loadDotenv();
  if (process.env.GITHUB_ACTIONS === "true" && !process.env.DATABASE_URL) {
    console.log(JSON.stringify({ event: "not_configured", detail: "DATABASE_URL secret not set; skipping" }));
    return;
  }
  const f = flags();
  const dryRun = !!f["dry-run"];
  const db = openDb(typeof f.db === "string" ? f.db : undefined);
  await migrate(db);
  try {
    const r = await runOpportunitiesIfDue(db, { force: !!f.force });
    const d = await deliverOutbox(db, parseWebhooks(process.env.DISCORD_WEBHOOKS_JSON), dryRun ? dryRunSender : discordSender, { limit: 40, dryRun, keyPrefixes: ["opps:", "deadline:"] });
    console.log(JSON.stringify({ event: "opportunities_cli", ...r, delivered: d.sent, delivery_failed: d.failed }));
    await recordProcessUsage(db, new Date(), false);
  } finally {
    db.close();
  }
}

main();
