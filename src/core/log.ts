/**
 * Structured logging that is safe for PUBLIC GitHub Actions logs.
 * Only aggregate, non-personal fields may be logged: counts, source keys (public), durations, statuses.
 * Never log job titles, scores, eligibility, profile data, URLs with tokens, or webhook URLs.
 */
const ALLOWED = /^[\w.:\-/ ]*$/;

function clean(v: unknown): unknown {
  if (typeof v === "number" || typeof v === "boolean" || v === null || v === undefined) return v;
  if (typeof v === "string") return ALLOWED.test(v) && !/https?:/.test(v) ? v.slice(0, 120) : "[redacted]";
  if (Array.isArray(v)) return v.slice(0, 50).map(clean);
  if (typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).slice(0, 60).map(([k, x]) => [k, clean(x)]));
  return "[redacted]";
}

export const log = {
  info(event: string, fields: Record<string, unknown> = {}) {
    console.log(JSON.stringify({ t: new Date().toISOString(), level: "info", event, ...(clean(fields) as object) }));
  },
  warn(event: string, fields: Record<string, unknown> = {}) {
    console.log(JSON.stringify({ t: new Date().toISOString(), level: "warn", event, ...(clean(fields) as object) }));
  },
  error(event: string, fields: Record<string, unknown> = {}) {
    console.error(JSON.stringify({ t: new Date().toISOString(), level: "error", event, ...(clean(fields) as object) }));
  },
};
