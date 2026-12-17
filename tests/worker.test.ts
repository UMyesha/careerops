import { describe, expect, it } from "vitest";
import { tick, type Env } from "../scheduler/cloudflare/src/index.js";

const env: Env = { GITHUB_TOKEN: "test-token-not-real", REPO: "UMyesha/careerops", WORKFLOW: "poll.yml", REF: "main" };

function mock(active: { in_progress?: number; queued?: number } = {}, dispatchStatus = 204) {
  const calls: { url: string; method: string; body?: string; auth?: string }[] = [];
  const f = async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body, auth: init?.headers?.authorization });
    if (url.endsWith("/dispatches")) return { status: dispatchStatus, ok: dispatchStatus < 300, json: async () => ({}) };
    const st = new URL(url).searchParams.get("status") as "in_progress" | "queued";
    return { status: 200, ok: true, json: async () => ({ total_count: active[st] ?? 0 }) };
  };
  return { f, calls };
}

describe("Cloudflare scheduler tick", () => {
  it("dispatches poll.yml on main via the official API when nothing is running", async () => {
    const { f, calls } = mock();
    expect((await tick(env, f)).action).toBe("dispatched");
    const d = calls.at(-1)!;
    expect(d.url).toBe("https://api.github.com/repos/UMyesha/careerops/actions/workflows/poll.yml/dispatches");
    expect(d.method).toBe("POST");
    expect(JSON.parse(d.body!)).toEqual({ ref: "main", inputs: { source: "cloudflare" } });
    expect(d.auth).toBe("Bearer test-token-not-real");
  });
  it("does not queue another run while one is running or queued", async () => {
    for (const active of [{ in_progress: 1 }, { queued: 1 }]) {
      const { f, calls } = mock(active);
      expect((await tick(env, f)).action).toBe("skipped_active_run");
      expect(calls.some((c) => c.method === "POST")).toBe(false);
    }
  });
  it("reports errors without leaking the token", async () => {
    const { f } = mock({}, 403);
    const r = await tick(env, f);
    expect(r.action).toBe("error");
    expect(JSON.stringify(r)).not.toContain("test-token");
    expect((await tick({ ...env, GITHUB_TOKEN: undefined }, f)).action).toBe("error");
    expect((await tick({ ...env, REPO: "x/y/../z" }, f)).action).toBe("error");
  });
});
