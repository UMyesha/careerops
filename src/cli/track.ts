import { openDb, migrate } from "../db/client.js";
import { flags, loadDotenv, positional } from "./args.js";

/**
 * Manual application tracking (you record what YOU did; CareerOps never applies or contacts anyone).
 * Usage:
 *   npm run track -- <jobId> <status> [--applied=2026-12-09] [--resume=v3] [--recruiter="name"] [--interview=2026-12-20] [--deadline=...] [--follow-up=...] [--notes="..."]
 *   npm run track -- --list
 * Status: interested | applied | oa | interviewing | offer | rejected | withdrawn | not_applying
 */
const STATUSES = ["interested", "applied", "oa", "interviewing", "offer", "rejected", "withdrawn", "not_applying"];

async function main() {
  loadDotenv();
  const f = flags();
  const db = openDb(typeof f.db === "string" ? f.db : undefined);
  await migrate(db);
  if (f.list) {
    const rows = (await db.execute(`SELECT a.job_id, a.status, a.applied_at, a.follow_up_at, j.company, j.title FROM applications a LEFT JOIN jobs j ON j.id = a.job_id ORDER BY a.updated_at DESC`)).rows;
    for (const r of rows) console.log(`${r.job_id}  ${String(r.status).padEnd(13)} ${r.company} — ${r.title}  applied:${r.applied_at ?? "-"} follow-up:${r.follow_up_at ?? "-"}`);
    db.close();
    return;
  }
  const [id, status] = positional();
  if (!id || !STATUSES.includes(status)) throw new Error(`usage: npm run track -- <jobId> <${STATUSES.join("|")}> [--notes=...]`);
  const s = (k: string) => (typeof f[k] === "string" ? (f[k] as string) : null);
  const now = new Date().toISOString();
  await db.batch(
    [
      {
        sql: `INSERT INTO applications (job_id, status, applied_at, resume_version, recruiter, interview_dates, assessment_deadline, follow_up_at, notes, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(job_id) DO UPDATE SET status = excluded.status, applied_at = COALESCE(excluded.applied_at, applications.applied_at),
                resume_version = COALESCE(excluded.resume_version, applications.resume_version), recruiter = COALESCE(excluded.recruiter, applications.recruiter),
                interview_dates = COALESCE(excluded.interview_dates, applications.interview_dates), assessment_deadline = COALESCE(excluded.assessment_deadline, applications.assessment_deadline),
                follow_up_at = COALESCE(excluded.follow_up_at, applications.follow_up_at), notes = COALESCE(excluded.notes, applications.notes), updated_at = excluded.updated_at`,
        args: [id, status, s("applied") ?? (status === "applied" ? now.slice(0, 10) : null), s("resume"), s("recruiter"), s("interview"), s("deadline"), s("follow-up"), s("notes"), now],
      },
      { sql: `UPDATE jobs SET user_status = ?, updated_at = ? WHERE id = ?`, args: [status, now, id] },
    ],
    "write",
  );
  console.log(`Recorded ${id} -> ${status}`);
  db.close();
}

main();
