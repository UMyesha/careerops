import type { Db } from "../db/client.js";

/**
 * Discord webhook delivery via the notifications outbox.
 *
 * Delivery guarantee: AT-LEAST-ONCE with duplicate mitigation.
 *  pending -> sending (timestamped, committed BEFORE the HTTP call) -> sent (Discord message id stored)
 *  If the process dies after Discord accepted the message but before `sent` is committed, the row stays
 *  `sending`. After STALE_SENDING_MIN it is re-sent exactly once, prefixed "(retry — may be a duplicate)".
 *  Rows are unique per dedupe_key, so repeated polling never creates a second alert for the same job.
 */

export const STALE_SENDING_MIN = 15;
const MAX_ATTEMPTS = 5;

export type WebhookMap = Record<string, string>;

export function parseWebhooks(json: string | undefined): WebhookMap {
  if (!json) return {};
  try {
    const m = JSON.parse(json) as Record<string, unknown>;
    const out: WebhookMap = {};
    for (const [k, v] of Object.entries(m)) {
      if (typeof v === "string" && /^https:\/\/(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/** Channels without their own webhook fall back along this chain, then to #priority-jobs. */
const CHANNEL_FALLBACK: Record<string, string[]> = { opportunities: ["deadlines"], internships: [] };

export function resolveChannel(channel: string, hooks: WebhookMap): string | undefined {
  for (const c of [channel, ...(CHANNEL_FALLBACK[channel] ?? [])]) if (hooks[c]) return hooks[c];
  return hooks["priority-jobs"] ?? Object.values(hooks)[0];
}

export interface Sender {
  send(webhookUrl: string, payload: unknown): Promise<{ ok: true; messageId?: string } | { ok: false; retryAfterMs?: number; error: string; permanent?: boolean }>;
}

export const discordSender: Sender = {
  async send(webhookUrl, payload) {
    try {
      const res = await fetch(`${webhookUrl}?wait=true`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15_000) });
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as { id?: string };
        return { ok: true, messageId: body.id };
      }
      const text = await res.text().catch(() => "");
      if (res.status === 429) {
        let ra = Number(res.headers.get("retry-after")) * 1000;
        try {
          ra = Math.max(ra || 0, (JSON.parse(text).retry_after ?? 0) * 1000);
        } catch {}
        return { ok: false, retryAfterMs: Math.min(ra || 2000, 60_000), error: "rate limited" };
      }
      // Never include the webhook URL in errors (it is a secret).
      return { ok: false, error: `HTTP ${res.status}`, permanent: res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 };
    } catch (e) {
      return { ok: false, error: `network: ${(e as Error).name}` };
    }
  },
};

/** Dry-run sender: records nothing externally. */
export const dryRunSender: Sender = {
  async send() {
    return { ok: true, messageId: "dry-run" };
  },
};

export interface DeliveryStats {
  sent: number;
  failed: number;
  resent: number;
  skipped_no_webhook: number;
}

export async function deliverOutbox(db: Db, hooks: WebhookMap, sender: Sender, opts: { limit: number; now?: Date; dryRun?: boolean; keyPrefixes?: string[] }): Promise<DeliveryStats> {
  const now = opts.now ?? new Date();
  const staleBefore = new Date(now.getTime() - STALE_SENDING_MIN * 60_000).toISOString();
  const rows = (
    await db.execute({
      sql: `SELECT id, dedupe_key, job_id, channel, payload, status, attempts, retry_resent FROM notifications
            WHERE (status = 'pending' OR (status = 'failed' AND attempts < ?) OR (status = 'sending' AND sending_at < ? AND retry_resent = 0))
              ${opts.keyPrefixes?.length ? `AND (${opts.keyPrefixes.map(() => "dedupe_key LIKE ?").join(" OR ")})` : ""}
            -- few, scheduled messages first (status, digests, opportunities, reminders), then priority job alerts, then the rest
            ORDER BY CASE WHEN job_id IS NULL THEN 0 WHEN channel = 'priority-jobs' THEN 1 ELSE 2 END, id LIMIT ?`,
      args: [MAX_ATTEMPTS, staleBefore, ...(opts.keyPrefixes ?? []).map((p) => `${p.replace(/[%_]/g, "")}%`), opts.limit],
    })
  ).rows;
  const stats: DeliveryStats = { sent: 0, failed: 0, resent: 0, skipped_no_webhook: 0 };
  for (const r of rows) {
    const id = Number(r.id);
    const hook = resolveChannel(String(r.channel), hooks);
    if (!hook && !opts.dryRun) {
      stats.skipped_no_webhook++;
      continue; // stays pending until a webhook is configured
    }
    const isResend = r.status === "sending";
    let payload = JSON.parse(String(r.payload)) as { embeds?: { title?: string }[]; content?: string };
    if (isResend) {
      payload = structuredClone(payload);
      if (payload.embeds?.[0]?.title) payload.embeds[0].title = `(retry — may be a duplicate) ${payload.embeds[0].title}`.slice(0, 256);
      else if (payload.content) payload.content = `(retry — may be a duplicate) ${payload.content}`.slice(0, 2000);
    }
    await db.execute({ sql: `UPDATE notifications SET status = 'sending', sending_at = ?, attempts = attempts + 1, retry_resent = retry_resent + ? WHERE id = ?`, args: [new Date().toISOString(), isResend ? 1 : 0, id] });
    let result = await sender.send(hook ?? "dry-run", payload);
    for (let i = 0; !result.ok && result.retryAfterMs && i < 3; i++) {
      await new Promise((res) => setTimeout(res, (result as { retryAfterMs: number }).retryAfterMs));
      result = await sender.send(hook ?? "dry-run", payload);
    }
    const ts = new Date().toISOString();
    if (result.ok) {
      stats.sent++;
      if (isResend) stats.resent++;
      await db.batch(
        [
          { sql: `UPDATE notifications SET status = 'sent', sent_at = ?, discord_message_id = ?, last_error = NULL WHERE id = ?`, args: [ts, result.messageId ?? null, id] },
          ...(r.job_id ? [{ sql: `UPDATE jobs SET notified_at = COALESCE(notified_at, ?) WHERE id = ?`, args: [ts, String(r.job_id)] }] : []),
        ],
        "write",
      );
    } else {
      stats.failed++;
      const dead = result.permanent || Number(r.attempts) + 1 >= MAX_ATTEMPTS;
      await db.execute({ sql: `UPDATE notifications SET status = ?, last_error = ? WHERE id = ?`, args: [dead ? "dead" : "failed", result.error.slice(0, 200), id] });
    }
    await new Promise((res) => setTimeout(res, 350)); // stay well under Discord's per-webhook rate limits
  }
  return stats;
}

export async function enqueue(db: Db, n: { dedupeKey: string; jobId?: string; channel: string; payload: unknown; suppressed?: boolean; status?: "pending" | "digest" }): Promise<boolean> {
  const r = await db.execute({
    sql: `INSERT OR IGNORE INTO notifications (dedupe_key, job_id, channel, payload, status, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [n.dedupeKey, n.jobId ?? null, n.channel, JSON.stringify(n.payload), n.suppressed ? "suppressed" : n.status ?? "pending", new Date().toISOString()],
  });
  return r.rowsAffected > 0;
}

export const ALERT_TTL_HOURS = 72;
export const DIGEST_EVERY_MIN = 60;
const DIGEST_MAX_LINES = 15;

/**
 * Stale-alert expiry: job alerts still undelivered after ALERT_TTL_HOURS (e.g. after a scheduler outage) are marked
 * 'expired' instead of being flushed late. Returns the number expired (reported in #system-status by the caller).
 */
export async function expireStale(db: Db, now = new Date(), ttlHours = ALERT_TTL_HOURS): Promise<number> {
  const before = new Date(now.getTime() - ttlHours * 3600_000).toISOString();
  const r = await db.execute({
    sql: `UPDATE notifications SET status = 'expired' WHERE job_id IS NOT NULL AND status IN ('pending','failed','digest') AND created_at < ?`,
    args: [before],
  });
  return r.rowsAffected;
}

/**
 * Converts queued digest lines into one message per channel (chunks of DIGEST_MAX_LINES) once the oldest line has waited
 * DIGEST_EVERY_MIN minutes. Member rows become 'digested' (each job is still notified exactly once, inside the digest).
 */
export async function buildDigests(db: Db, now = new Date(), force = false, opts: { everyMin?: number; maxLines?: number } = {}): Promise<number> {
  const everyMin = opts.everyMin ?? DIGEST_EVERY_MIN;
  const maxLines = opts.maxLines ?? DIGEST_MAX_LINES;
  const rows = (await db.execute(`SELECT id, channel, payload, created_at FROM notifications WHERE status = 'digest' ORDER BY channel, id`)).rows;
  const byChannel = new Map<string, { id: number; line: string; created: string }[]>();
  for (const r of rows) {
    const line = (JSON.parse(String(r.payload)) as { digest?: string }).digest;
    if (!line) continue;
    const list = byChannel.get(String(r.channel)) ?? [];
    list.push({ id: Number(r.id), line, created: String(r.created_at) });
    byChannel.set(String(r.channel), list);
  }
  let made = 0;
  for (const [channel, list] of byChannel) {
    const oldest = Math.min(...list.map((x) => new Date(x.created).getTime()));
    if (!force && now.getTime() - oldest < everyMin * 60_000) continue;
    for (let i = 0; i < list.length; i += maxLines) {
      const part = list.slice(i, i + maxLines);
      const key = `digest:${channel}:${part[0].id}`;
      const payload = {
        username: "CareerOps",
        allowed_mentions: { parse: [] },
        embeds: [{ title: `🗂️ ${part.length} more match${part.length === 1 ? "" : "es"} — #${channel}`, description: part.map((x) => x.line).join("\n").slice(0, 4000), color: 0x546e7a,
          footer: { text: "Lower-priority or no explicit entry-level signal. Details: npm run show -- <id> · /careerops-analyze <id>" } }],
      };
      await db.batch([
        { sql: `INSERT OR IGNORE INTO notifications (dedupe_key, job_id, channel, payload, status, created_at) VALUES (?, NULL, ?, ?, 'pending', ?)`, args: [key, channel, JSON.stringify(payload), now.toISOString()] },
        { sql: `UPDATE notifications SET status = 'digested', sent_at = ? WHERE id IN (${part.map(() => "?").join(",")})`, args: [now.toISOString(), ...part.map((x) => x.id)] },
        { sql: `UPDATE jobs SET notified_at = COALESCE(notified_at, ?) WHERE id IN (SELECT job_id FROM notifications WHERE id IN (${part.map(() => "?").join(",")}))`, args: [now.toISOString(), ...part.map((x) => x.id)] },
      ], "write");
      made++;
    }
  }
  return made;
}

export async function pingHealthcheck(url: string | undefined, suffix: "" | "/start" | "/fail", body?: string): Promise<void> {
  if (!url || !/^https:\/\/(hc-ping\.com|healthchecks\.io)\//.test(url)) return;
  try {
    const r = await fetch(url + suffix, { method: "POST", body: body?.slice(0, 10_000), signal: AbortSignal.timeout(10_000) });
    // Status only (the ping URL is a secret and is never logged).
    console.log(JSON.stringify({ event: "healthcheck_ping", kind: suffix || "/success", status: r.status }));
  } catch (e) {
    // Never fail the run because the monitor is unreachable.
    console.log(JSON.stringify({ event: "healthcheck_ping", kind: suffix || "/success", status: "error", error: String((e as Error)?.name ?? "Error") }));
  }
}
