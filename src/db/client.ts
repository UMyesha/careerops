import { createClient, type Client, type InStatement, type InValue } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { MIGRATIONS } from "./migrations.js";

export type Db = Client;

export function openDb(url = process.env.DATABASE_URL || "file:./data/careerops.db", authToken = process.env.DATABASE_AUTH_TOKEN || undefined): Db {
  if (url.startsWith("file:") && !url.includes(":memory:")) {
    const p = url.slice(5);
    mkdirSync(dirname(resolve(p)), { recursive: true });
  }
  return instrument(createClient({ url, authToken }));
}

/**
 * Usage metering for free-tier budgeting: rows written (rowsAffected) and rows returned per process.
 * Note: Turso bills row READS as rows scanned, which can exceed rows returned for unindexed queries; treat `rows_returned`
 * as a lower bound and check the Turso dashboard after deployment.
 */
export const dbStats = { statements: 0, rows_written: 0, rows_returned: 0, writes_by_table: {} as Record<string, number> };
function tableOf(s: InStatement | string): string {
  const sql = typeof s === "string" ? s : s.sql;
  const m = sql.match(/^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO)\s+([a-z_]+)/i);
  return m ? m[1].toLowerCase() : "other";
}
function count(s: InStatement | string, r: { rowsAffected: number; rows: unknown[] }): void {
  dbStats.statements++;
  dbStats.rows_written += r.rowsAffected;
  dbStats.rows_returned += r.rows.length;
  if (r.rowsAffected) {
    const t = tableOf(s);
    dbStats.writes_by_table[t] = (dbStats.writes_by_table[t] ?? 0) + r.rowsAffected;
  }
}
function instrument(c: Client): Client {
  const exec = c.execute.bind(c) as (s: InStatement | string) => Promise<Awaited<ReturnType<Client["execute"]>>>;
  const batch = c.batch.bind(c);
  (c as { execute: unknown }).execute = async (s: InStatement | string) => {
    const r = await exec(s);
    count(s, r);
    return r;
  };
  (c as { batch: unknown }).batch = async (stmts: InStatement[], mode?: Parameters<Client["batch"]>[1]) => {
    const rs = await batch(stmts, mode);
    rs.forEach((r, i) => count(stmts[i], r));
    return rs;
  };
  return c;
}

export async function migrate(db: Db): Promise<void> {
  await db.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`);
  const done = new Set((await db.execute(`SELECT id FROM schema_migrations`)).rows.map((r) => Number(r.id)));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.batch(
      [...m.sql, { sql: `INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)`, args: [m.id, m.name, new Date().toISOString()] }],
      "write",
    );
  }
}

/** Execute statements in chunks to keep requests to remote databases bounded. */
export async function batchWrite(db: Db, stmts: InStatement[], chunk = 200): Promise<void> {
  for (let i = 0; i < stmts.length; i += chunk) {
    const part = stmts.slice(i, i + chunk);
    if (part.length) await db.batch(part, "write");
  }
}

export async function getMeta(db: Db, key: string): Promise<string | undefined> {
  const r = await db.execute({ sql: `SELECT value FROM meta WHERE key = ?`, args: [key] });
  return r.rows[0] ? String(r.rows[0].value) : undefined;
}

export function setMetaStmt(key: string, value: string): InStatement {
  return { sql: `INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, args: [key, value, new Date().toISOString()] };
}

export const j = (v: unknown): InValue => (v === undefined || v === null ? null : JSON.stringify(v));
export const n = (v: unknown): InValue => (v === undefined || v === null || v === "" ? null : (v as InValue));
