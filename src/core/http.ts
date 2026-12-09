import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Hardened HTTP client for untrusted endpoints:
 *  - https only (http allowed only for explicitly allowlisted hosts in tests)
 *  - DNS resolution with private/loopback/link-local/metadata address rejection (SSRF guard)
 *  - manual redirect following with re-validation at every hop (max 3)
 *  - timeouts, size caps, retry with exponential backoff + jitter, Retry-After support
 *  - per-host concurrency limiting and a global concurrency limit
 *  - conditional requests (ETag / Last-Modified)
 */

export class HttpError extends Error {
  constructor(
    message: string,
    public status: number | null,
    public retryable: boolean,
  ) {
    super(message);
  }
}

export interface FetchOptions {
  method?: "GET" | "POST" | "HEAD";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  retries?: number;
  etag?: string;
  lastModified?: string;
  /** Hosts a redirect may land on; default: any public host. */
  redirectAllowlist?: string[];
  maxRedirects?: number;
}

export interface FetchResult {
  status: number;
  notModified: boolean;
  text: string;
  bytes: number;
  etag?: string;
  lastModified?: string;
  finalUrl: string;
}

const USER_AGENT = "CareerOps/0.1 (personal noncommercial job alerts; low-frequency polling)";

// ---------- SSRF guard ----------

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const p = ip.split(".").map(Number);
    const [a, b] = p;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) || // link-local / cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224 // multicast/reserved
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::1" || s === "::") return true;
    if (s.startsWith("fc") || s.startsWith("fd")) return true; // ULA
    if (s.startsWith("fe8") || s.startsWith("fe9") || s.startsWith("fea") || s.startsWith("feb")) return true; // link-local
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return false;
  }
  return true; // not an IP => treat as unsafe here
}

const dnsCache = new Map<string, Promise<void>>();

/** Throws unless the URL is https and its host resolves only to public addresses. */
export async function assertSafeUrl(raw: string, opts: { allowHttpHosts?: string[] } = {}): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError("invalid URL", null, false);
  }
  const host = u.hostname.toLowerCase();
  const httpOk = u.protocol === "http:" && (opts.allowHttpHosts ?? []).includes(host);
  if (u.protocol !== "https:" && !httpOk) throw new HttpError(`blocked scheme ${u.protocol}`, null, false);
  if (u.username || u.password) throw new HttpError("credentials in URL are not allowed", null, false);
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local"))
    throw new HttpError("blocked internal hostname", null, false);
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new HttpError("blocked private address", null, false);
    return u;
  }
  let p = dnsCache.get(host);
  if (!p) {
    p = lookup(host, { all: true }).then((addrs) => {
      if (addrs.length === 0) throw new HttpError("DNS: no addresses", null, true);
      for (const a of addrs) if (isPrivateAddress(a.address)) throw new HttpError("host resolves to a private address", null, false);
    });
    dnsCache.set(host, p);
    p.catch(() => dnsCache.delete(host));
  }
  await p;
  return u;
}

// ---------- concurrency ----------

export class Semaphore {
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(private max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

export class HostLimiter {
  private sems = new Map<string, Semaphore>();
  constructor(
    private perHost: Record<string, number>,
    private dflt: number,
  ) {}
  for(host: string): Semaphore {
    let s = this.sems.get(host);
    if (!s) {
      s = new Semaphore(this.perHost[host] ?? this.dflt);
      this.sems.set(host, s);
    }
    return s;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let hostLimiter = new HostLimiter({}, 4);

// Observed rate limits: a 429 pauses ALL requests to that host (shared cool-down), and per-host counters are kept
// so runs can report request volume and throttling.
const hostPause = new Map<string, number>();
export const httpStats: Record<string, { requests: number; bytes: number; throttled: number; errors: number }> = {};
function stat(host: string) {
  return (httpStats[host] ??= { requests: 0, bytes: 0, throttled: 0, errors: 0 });
}
export function resetHttpStats(): void {
  for (const k of Object.keys(httpStats)) delete httpStats[k];
  hostPause.clear();
}
async function waitForHost(host: string): Promise<void> {
  for (;;) {
    const until = hostPause.get(host) ?? 0;
    const wait = until - Date.now();
    if (wait <= 0) return;
    await sleep(Math.min(wait, 30_000));
  }
}
let globalSem = new Semaphore(24);

export function configureHttp(perHost: Record<string, number>, dflt: number, global: number): void {
  hostLimiter = new HostLimiter(perHost, dflt);
  globalSem = new Semaphore(global);
}


// ---------- fetch ----------

export async function httpFetch(url: string, o: FetchOptions = {}): Promise<FetchResult> {
  const host = new URL(url).hostname.toLowerCase();
  const retries = o.retries ?? 2;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await waitForHost(host);
      const r = await globalSem.run(() => hostLimiter.for(host).run(async () => {
        await waitForHost(host);
        stat(host).requests++;
        return fetchOnce(url, o);
      }));
      stat(host).bytes += r.bytes;
      return r;
    } catch (e) {
      lastErr = e;
      const he = e instanceof HttpError ? e : new HttpError(String((e as Error)?.message ?? e), null, true);
      if (he.status === 429) {
        stat(host).throttled++;
        const ra = (e as { retryAfterMs?: number }).retryAfterMs ?? 15_000;
        hostPause.set(host, Math.max(hostPause.get(host) ?? 0, Date.now() + ra));
      } else stat(host).errors++;
      if (!he.retryable || attempt === retries) throw he;
      const ra = (e as { retryAfterMs?: number }).retryAfterMs;
      const backoff = ra ?? Math.min(30_000, 1000 * 2 ** attempt) + Math.random() * 500;
      await sleep(Math.min(backoff, 30_000));
    }
  }
  throw lastErr;
}

async function fetchOnce(url: string, o: FetchOptions): Promise<FetchResult> {
  let current = url;
  const maxRedirects = o.maxRedirects ?? 3;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = await assertSafeUrl(current);
    if (hop > 0 && o.redirectAllowlist && !o.redirectAllowlist.some((h) => u.hostname === h || u.hostname.endsWith("." + h)))
      throw new HttpError(`redirect to non-allowlisted host`, null, false);
    const headers: Record<string, string> = { "user-agent": USER_AGENT, accept: "application/json, text/csv, text/plain, */*", ...o.headers };
    if (o.etag) headers["if-none-match"] = o.etag;
    if (o.lastModified) headers["if-modified-since"] = o.lastModified;
    let res: Response;
    try {
      res = await fetch(u, { method: o.method ?? "GET", headers, body: o.body, redirect: "manual", signal: AbortSignal.timeout(o.timeoutMs ?? 30_000) });
    } catch (e) {
      throw new HttpError(`network error: ${(e as Error).name}`, null, true);
    }
    if (res.status >= 300 && res.status < 400 && res.status !== 304) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new HttpError("redirect without location", res.status, false);
      current = new URL(loc, u).toString();
      if (o.method === "HEAD" && hop === maxRedirects) break;
      continue;
    }
    if (res.status === 304) {
      await res.body?.cancel();
      return { status: 304, notModified: true, text: "", bytes: 0, etag: o.etag, lastModified: o.lastModified, finalUrl: current };
    }
    if (res.status === 429 || res.status >= 500) {
      await res.body?.cancel();
      const err = new HttpError(`HTTP ${res.status}`, res.status, true) as HttpError & { retryAfterMs?: number };
      const ra = Number(res.headers.get("retry-after"));
      if (Number.isFinite(ra) && ra > 0) err.retryAfterMs = Math.min(ra * 1000, 30_000);
      throw err;
    }
    if (res.status >= 400) {
      await res.body?.cancel();
      throw new HttpError(`HTTP ${res.status}`, res.status, false);
    }
    if (o.method === "HEAD") {
      return { status: res.status, notModified: false, text: "", bytes: 0, finalUrl: current };
    }
    const text = await readCapped(res, o.maxBytes ?? 20_000_000);
    return {
      status: res.status,
      notModified: false,
      text,
      bytes: Buffer.byteLength(text),
      etag: res.headers.get("etag") ?? undefined,
      lastModified: res.headers.get("last-modified") ?? undefined,
      finalUrl: current,
    };
  }
  return { status: 399, notModified: false, text: "", bytes: 0, finalUrl: current };
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new HttpError(`response too large (${declared} bytes)`, res.status, false);
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(`response exceeded ${maxBytes} bytes`, res.status, false);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function fetchJson<T = unknown>(url: string, o: FetchOptions = {}): Promise<{ data: T | null; res: FetchResult }> {
  const res = await httpFetch(url, o);
  if (res.notModified) return { data: null, res };
  try {
    return { data: JSON.parse(res.text) as T, res };
  } catch {
    throw new HttpError("invalid JSON", res.status, false);
  }
}

/** Resolve a shortlink by following redirects with HEAD, only to allowlisted shortlink hosts. Returns undefined on failure. */
export async function resolveShortlink(url: string): Promise<string | undefined> {
  try {
    let current = url;
    for (let hop = 0; hop < 4; hop++) {
      const u = await assertSafeUrl(current);
      const res = await globalSem.run(() =>
        hostLimiter.for(u.hostname).run(() => fetch(u, { method: "HEAD", redirect: "manual", headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) })),
      );
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, u).toString();
        if (!isShortlinkHost(new URL(current).hostname)) return current;
        continue;
      }
      return hop === 0 ? undefined : current;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export const SHORTLINK_HOSTS = ["go.vansh.nyc"];
export function isShortlinkHost(h: string): boolean {
  return SHORTLINK_HOSTS.includes(h.toLowerCase());
}
