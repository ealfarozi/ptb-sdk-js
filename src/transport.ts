import { PTBConnectionError, PTBError, errorFromResponse } from "./errors.js";
import { type Billing, type PTBResponse, nextCursor } from "./response.js";
import { VERSION } from "./version.js";

export const DEFAULT_BASE_URL = "https://api.papertobillion.com/v1";
/**
 * Retried automatically. HTTP 202 is what the server answers while data is still being prepared
 * (alongside 503 `preparing`), so it is retried like a 503 and honours `Retry-After`.
 */
const RETRY_STATUSES = new Set([202, 429, 500, 502, 503, 504]);

export interface ClientOptions {
  /** Defaults to `process.env.PTB_API_KEY`. */
  apiKey?: string;
  /** Defaults to `process.env.PTB_BASE_URL` or https://api.papertobillion.com/v1 */
  baseUrl?: string;
  /** Per-attempt timeout in ms (default 30000). */
  timeoutMs?: number;
  /** Retries for 202/429/5xx/network errors (default 3). */
  maxRetries?: number;
  /** Base backoff in ms (default 500); doubled each attempt with jitter, capped by `backoffMaxMs`. */
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Custom fetch (tests, proxies). */
  fetch?: typeof fetch;
  /** Extra headers sent with every request. */
  headers?: Record<string, string>;
  userAgent?: string;
}

export interface RequestOptions {
  /** Sent as `If-None-Match`; a 304 answer is billed like a full response and returns `notModified: true`. */
  ifNoneMatch?: string;
  /**
   * Sent as `Idempotency-Key`. Generated automatically (and reused across retries of that call) when omitted.
   * For iterators each page gets its own key, derived as `${key}:${page}`.
   */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/** Options for `liveWindows`. */
export interface LiveWindowsOptions extends RequestOptions {
  /**
   * Maximum number of requests (pages). Required: every page of today's session is a separate
   * 5 Kredit hit. Values below 1 mean 1.
   */
  maxPages: number;
}

function env(name: string): string | undefined {
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return p?.env?.[name];
}

function int(v: string | null): number | undefined {
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

/** @internal */
export function parseRetryAfter(v: string | null): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(0, n * 1000);
  const t = Date.parse(v);
  return Number.isNaN(t) ? undefined : Math.max(0, t - Date.now());
}

interface WireBilling {
  credits_charged?: number;
  balance_after?: number;
  free?: boolean;
  rule?: string;
  trades_billed?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function uuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** @internal HTTP layer shared by the endpoint classes. Not part of the public API. */
export class Transport {
  readonly #apiKey: string;
  readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly extraHeaders: Record<string, string>;
  private readonly userAgent: string;

  constructor(opts: ClientOptions = {}) {
    const key = opts.apiKey ?? env("PTB_API_KEY");
    if (!key) throw new PTBError("API key missing: pass { apiKey } or set the PTB_API_KEY environment variable");
    this.#apiKey = key;
    this.baseUrl = (opts.baseUrl ?? env("PTB_BASE_URL") ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.maxRetries = opts.maxRetries ?? 3;
    this.backoffBaseMs = opts.backoffBaseMs ?? 500;
    this.backoffMaxMs = opts.backoffMaxMs ?? 30_000;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.extraHeaders = opts.headers ?? {};
    this.userAgent = opts.userAgent ?? `ptb-sdk-js/${VERSION}`;
  }

  private delay(attempt: number, retryAfterMs?: number): number {
    if (retryAfterMs !== undefined) return retryAfterMs;
    const d = Math.min(this.backoffMaxMs, this.backoffBaseMs * 2 ** attempt);
    return d * (0.5 + Math.random() / 2);
  }

  buildUrl(path: string, params?: Record<string, unknown>): string {
    const u = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v === undefined || v === null) continue;
      u.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
    }
    return u.toString();
  }

  private headers(method: string, opts: RequestOptions, idemKey?: string): Record<string, string> {
    const h: Record<string, string> = {
      Accept: "application/json",
      ...this.extraHeaders,
      Authorization: `Bearer ${this.#apiKey}`,
    };
    if (!(globalThis as { window?: unknown }).window) h["User-Agent"] = this.userAgent;
    if (method === "POST" || method === "PUT" || method === "PATCH") h["Content-Type"] = "application/json";
    // One key per logical call (GET included), reused on every retry of that call.
    h["Idempotency-Key"] = idemKey ?? opts.idempotencyKey ?? uuid();
    if (opts.ifNoneMatch) h["If-None-Match"] = opts.ifNoneMatch;
    return h;
  }

  /** Raw fetch with auth, no retries or parsing. */
  async raw(
    method: string,
    path: string,
    params?: Record<string, unknown>,
    opts: RequestOptions = {},
  ): Promise<Response> {
    return this.fetchImpl(this.buildUrl(path, params), {
      method,
      headers: this.headers(method, opts),
      signal: opts.signal,
    });
  }

  async request<T>(
    method: string,
    path: string,
    params?: Record<string, unknown>,
    body?: unknown,
    opts: RequestOptions = {},
  ): Promise<PTBResponse<T>> {
    const url = this.buildUrl(path, params);
    const idem = opts.idempotencyKey ?? uuid();
    const headers = this.headers(method, opts, idem);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    for (let attempt = 0; ; attempt++) {
      opts.signal?.throwIfAborted();
      let res: Response;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      const onAbort = () => ctrl.abort();
      opts.signal?.addEventListener("abort", onAbort);
      try {
        res = await this.fetchImpl(url, { method, headers, body: payload, signal: ctrl.signal });
      } catch (e) {
        if (opts.signal?.aborted) throw e;
        if (attempt < this.maxRetries) {
          await sleep(this.delay(attempt));
          continue;
        }
        throw new PTBConnectionError(String((e as Error)?.message ?? e));
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
      }
      if (RETRY_STATUSES.has(res.status) && attempt < this.maxRetries) {
        await res.body?.cancel().catch(() => {});
        await sleep(this.delay(attempt, parseRetryAfter(res.headers.get("retry-after"))));
        continue;
      }
      return this.parse<T>(res);
    }
  }

  private async parse<T>(res: Response): Promise<PTBResponse<T>> {
    const h = res.headers;
    const headerCharged = int(h.get("x-ptb-credits-charged"));
    const headerRemaining = int(h.get("x-ptb-credits-remaining"));
    const billing: Billing = { charged: headerCharged, remaining: headerRemaining };
    const rateLimit = {
      limit: int(h.get("ratelimit-limit")),
      remaining: int(h.get("ratelimit-remaining")),
      reset: int(h.get("ratelimit-reset")),
    };
    const base = {
      billing,
      rateLimit,
      etag: h.get("etag") ?? undefined,
      requestId: h.get("x-request-id") ?? undefined,
      status: res.status,
      headers: h,
    };
    if (res.status === 304) return { ...base, data: null, meta: {}, notModified: true, body: undefined };
    const text = await res.text();
    let body: unknown = text;
    if ((h.get("content-type") ?? "").includes("json")) {
      try {
        body = JSON.parse(text);
      } catch {
        /* keep text */
      }
    }
    const isObj = body !== null && typeof body === "object" && !Array.isArray(body);
    if (res.status >= 400 || (res.status === 202 && isObj && "error" in (body as object))) {
      throw errorFromResponse(res.status, body, base.requestId, parseRetryAfter(h.get("retry-after")));
    }
    if (!isObj) return { ...base, data: body as T, meta: {}, notModified: false, body };
    const b = body as { data?: T; meta?: Record<string, unknown>; billing?: WireBilling; request_id?: string };
    const wb = b.billing ?? {};
    if (typeof wb.credits_charged === "number") billing.charged = wb.credits_charged;
    if (typeof wb.balance_after === "number") {
      billing.balanceAfter = wb.balance_after;
      billing.remaining ??= wb.balance_after;
    }
    if (typeof wb.free === "boolean") billing.free = wb.free;
    if (typeof wb.rule === "string") billing.rule = wb.rule;
    if (typeof wb.trades_billed === "number") billing.tradesBilled = wb.trades_billed;
    // POST /batch answers {status, results, billing} without a "data" envelope: expose the rest as data.
    let data: unknown = b.data ?? null;
    if (!("data" in b)) {
      const { billing: _b, meta: _m, request_id: _r, ...rest } = body as Record<string, unknown>;
      data = Object.keys(rest).length ? rest : null;
    }
    return {
      ...base,
      data: data as T | null,
      meta: b.meta ?? {},
      requestId: b.request_id ?? base.requestId,
      notModified: false,
      body,
    };
  }

  /**
   * Follows `meta.next_cursor`. Options are forwarded per page: `signal` to every page; `ifNoneMatch` to the
   * first page only (an ETag belongs to one page; a 304 ends the iteration with no rows); `idempotencyKey`
   * as `${key}:${page}` so every page is its own idempotent request.
   */
  async *paginate<R>(path: string, params: Record<string, unknown>, opts: RequestOptions = {}): AsyncGenerator<R> {
    const p: Record<string, unknown> = { ...params };
    for (let page = 0; ; page++) {
      const pageOpts: RequestOptions = { signal: opts.signal };
      if (page === 0 && opts.ifNoneMatch) pageOpts.ifNoneMatch = opts.ifNoneMatch;
      if (opts.idempotencyKey) pageOpts.idempotencyKey = `${opts.idempotencyKey}:${page}`;
      const res = await this.request<R[]>("GET", path, p, undefined, pageOpts);
      if (res.notModified) return;
      for (const row of res.data ?? []) yield row;
      const cur = nextCursor(res.meta);
      if (!cur) return;
      p.cursor = cur;
    }
  }

  /**
   * Walks today's session backwards over `meta.live_window` (see `PTB.liveWindows`). Options per page:
   * `signal` to every page, `ifNoneMatch` to the first page only (a 304 ends the walk), `idempotencyKey`
   * as `${key}:${page}`.
   */
  async *liveWindows<T>(
    path: string,
    params: Record<string, unknown>,
    opts: LiveWindowsOptions,
  ): AsyncGenerator<PTBResponse<T>> {
    const max = Math.max(1, Math.trunc(Number(opts.maxPages) || 1));
    const p: Record<string, unknown> = { ...params };
    for (let page = 0; page < max; page++) {
      const pageOpts: RequestOptions = { signal: opts.signal };
      if (page === 0 && opts.ifNoneMatch) pageOpts.ifNoneMatch = opts.ifNoneMatch;
      if (opts.idempotencyKey) pageOpts.idempotencyKey = `${opts.idempotencyKey}:${page}`;
      const res = await this.request<T>("GET", path, p, undefined, pageOpts);
      yield res;
      const lw = res.meta.live_window;
      if (res.notModified || !lw || !lw.has_older || lw.next_before_seq == null) return;
      p.before_seq = lw.next_before_seq;
    }
  }
}
