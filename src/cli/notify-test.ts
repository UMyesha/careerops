import { discordSender, parseWebhooks } from "../notify/discord.js";
import { buildStatusMessage } from "../notify/format.js";
import { flags, loadDotenv } from "./args.js";

/**
 * Sends one clearly-labelled synthetic TEST message to each configured channel (or --channel=name).
 * Verifies webhook configuration end to end. Contains no job or personal data.
 */
async function main() {
  loadDotenv();
  const f = flags();
  const hooks = parseWebhooks(process.env.DISCORD_WEBHOOKS_JSON);
  const names = typeof f.channel === "string" ? [f.channel] : Object.keys(hooks);
  if (!names.length) {
    console.log("No valid webhooks in DISCORD_WEBHOOKS_JSON (see docs/SETUP.md).");
    process.exitCode = 1;
    return;
  }
  for (const name of names) {
    const url = hooks[name];
    if (!url) {
      console.log(`${name}: no webhook configured`);
      continue;
    }
    const r = await discordSender.send(url, buildStatusMessage(`🧪 CareerOps test message — #${name}`, ["This is a synthetic test. If you can read it, this channel's webhook works.", `Sent ${new Date().toISOString()}`]));
    console.log(`${name}: ${r.ok ? "delivered" : `FAILED (${r.error})`}`);
    if (!r.ok) process.exitCode = 1;
    await new Promise((res) => setTimeout(res, 500));
  }
}

main();
