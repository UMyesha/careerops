/**
 * CareerOps scheduler (Cloudflare Workers, free plan).
 *
 * Every 10 minutes (Cron Trigger) this Worker asks GitHub to run the `poll` workflow on `main` through the official
 * workflow_dispatch API. It has NO public HTTP endpoint (workers_dev and preview URLs are disabled in wrangler.toml,
 * and the fetch handler refuses everything).
 *
 * Overlap protection: if a poll run is already queued or in progress, this tick does nothing (GitHub's concurrency
 * group is the second guard). Health monitoring stays end-to-end: Healthchecks.io is pinged by the poll itself when
 * it finishes, so a broken Worker, token or workflow all show up as missed pings.
 *
 * Secret: GITHUB_TOKEN — a fine-grained PAT limited to the one repository with "Actions: Read and write" only.
 * It is read from the encrypted Worker secret and never logged.
 */

export interface Env {
  GITHUB_TOKEN?: string;
  REPO: string; // "owner/name"
  WORKFLOW: string; // "poll.yml"
  REF: string; // "main"
}

type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;

export interface TickResult {
  action: "dispatched" | "skipped_active_run" | "error";
  detail: string;
}

const API = "https://api.github.com";

function headers(token: string): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "careerops-scheduler",
    "content-type": "application/json",
  };
}

export async function tick(env: Env, fetchImpl: FetchLike): Promise<TickResult> {
  if (!env.GITHUB_TOKEN) return { action: "error", detail: "GITHUB_TOKEN secret is not set" };
  if (!/^[\w.-]+\/[\w.-]+$/.test(env.REPO) || !/^[\w.-]+\.ya?ml$/.test(env.WORKFLOW) || !/^[\w./-]+$/.test(env.REF)) return { action: "error", detail: "invalid REPO/WORKFLOW/REF vars" };
  const base = `${API}/repos/${env.REPO}/actions/workflows/${env.WORKFLOW}`;
  const h = headers(env.GITHUB_TOKEN);

  // 1. Overlap guard: do not queue another run while one is waiting or running.
  for (const status of ["in_progress", "queued"]) {
    const r = await fetchImpl(`${base}/runs?status=${status}&per_page=1`, { headers: h });
    if (!r.ok) return { action: "error", detail: `list runs (${status}) HTTP ${r.status}` };
    const body = (await r.json()) as { total_count?: number };
    if ((body.total_count ?? 0) > 0) return { action: "skipped_active_run", detail: `a ${status} run exists` };
  }

  // 2. Dispatch (204 No Content on success).
  const d = await fetchImpl(`${base}/dispatches`, { method: "POST", headers: h, body: JSON.stringify({ ref: env.REF, inputs: { source: "cloudflare" } }) });
  if (d.status !== 204) return { action: "error", detail: `dispatch HTTP ${d.status}` };
  return { action: "dispatched", detail: `${env.WORKFLOW}@${env.REF}` };
}

export default {
  async scheduled(_controller: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(
      tick(env, fetch as unknown as FetchLike).then(
        // Logs carry only the outcome (no token, no response bodies).
        (r) => console.log(JSON.stringify({ event: "careerops_tick", ...r })),
        (e) => console.log(JSON.stringify({ event: "careerops_tick", action: "error", detail: String((e as Error)?.name ?? "Error") })),
      ),
    );
  },
  // No public endpoint: refuse any HTTP request that somehow reaches the Worker.
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },
};
