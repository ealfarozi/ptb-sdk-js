import { afterEach, describe, expect, it, vi } from "vitest";
import { OPERATIONS } from "../src/endpoints.js";
import {
  APIError,
  AccessBlockedError,
  DataPreparingError,
  IdempotencyInProgressError,
  InsufficientCreditsError,
  InvalidParamsError,
  NotFoundError,
  PTB,
  PTBConnectionError,
  PTBError,
  RangeTooLargeError,
  RateLimitedError,
  ServerError,
  SymbolNotFoundError,
  UnauthorizedError,
} from "../src/index.js";

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;

function client(h: Handler, extra: Record<string, unknown> = {}) {
  const fetch = vi.fn(async (u: string | URL | Request, init?: RequestInit) => h(new URL(String(u)), init ?? {}));
  const c = new PTB({ apiKey: "ptbk_test_dummy", baseUrl: "https://api.test/v1", backoffBaseMs: 0, fetch, ...extra });
  return { c, fetch };
}

function ok(data: unknown, meta: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return new Response(
    JSON.stringify({
      data,
      meta,
      billing: { credits_charged: 1, balance_after: 99, free: false, rule: "hit" },
      request_id: "req_1",
    }),
    {
      status: 200,
      headers: {
        "content-type": "application/json",
        "x-ptb-credits-charged": "1",
        "x-ptb-credits-remaining": "99",
        etag: '"abc"',
        "ratelimit-remaining": "149",
        ...headers,
      },
    },
  );
}

const err = (status: number, code: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code, message: "m", docs_url: "https://d" }, request_id: "req_9" }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

describe("PTB client", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("netFlow sends from and to for a range", async () => {
    const { c } = client((url) => {
      expect(Object.fromEntries(url.searchParams)).toEqual({ from: "2026-12-01", to: "2026-12-29" });
      return ok({ sessions: 19, missing_sessions: [], rows: [] });
    });
    const r = await c.market.netFlow({ from: "2026-12-01", to: "2026-12-29" });
    expect(r.data?.sessions).toBe(19);
  });

  it("needs a key", () => {
    const old = process.env.PTB_API_KEY;
    process.env.PTB_API_KEY = "";
    expect(() => new PTB()).toThrow(PTBError);
    process.env.PTB_API_KEY = old;
  });

  it("reads PTB_API_KEY and sends bearer, parses billing", async () => {
    process.env.PTB_API_KEY = "ptbk_test_env";
    let auth = "";
    let url = "";
    const c = new PTB({
      baseUrl: "https://api.test/v1",
      fetch: async (u, init) => {
        auth = (init?.headers as Record<string, string>).Authorization;
        url = String(u);
        return ok({ last: 9850 });
      },
    });
    const r = await c.stocks.orderbook("BBCA", { depth: 5 });
    expect(auth).toBe("Bearer ptbk_test_env");
    expect(url).toBe("https://api.test/v1/stocks/BBCA/orderbook?depth=5");
    expect(r.data).toEqual({ last: 9850 });
    expect(r.billing.charged).toBe(1);
    expect(r.billing.remaining).toBe(99);
    expect(r.etag).toBe('"abc"');
    expect(r.rateLimit.remaining).toBe(149);
    expect(r.requestId).toBe("req_1");
    process.env.PTB_API_KEY = "";
  });

  it("honours Retry-After on 429", async () => {
    vi.useFakeTimers();
    let n = 0;
    const { c } = client(() => (++n < 3 ? err(429, "rate_limited", { "retry-after": "2" }) : ok({ x: 1 })));
    const p = c.market.flow();
    await vi.advanceTimersByTimeAsync(1999);
    expect(n).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(n).toBe(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect((await p).data).toEqual({ x: 1 });
    vi.useRealTimers();
  });

  it("retries 5xx then throws ServerError", async () => {
    let n = 0;
    const { c } = client(
      () => {
        n++;
        return err(503, "unavailable");
      },
      { maxRetries: 2 },
    );
    await expect(c.market.flow()).rejects.toBeInstanceOf(ServerError);
    expect(n).toBe(3);
  });

  it("retries HTTP 202 (data being prepared)", async () => {
    let n = 0;
    const { c } = client(() => (++n === 1 ? err(202, "preparing", { "retry-after": "0" }) : ok([{ broker: "YP" }])));
    expect((await c.stocks.brokersInventory("BBCA")).data).toEqual([{ broker: "YP" }]);
  });

  it("retries 503 preparing", async () => {
    let n = 0;
    const { c } = client(() => (++n === 1 ? err(503, "preparing", { "retry-after": "0" }) : ok([{ broker: "YP" }])));
    expect((await c.stocks.brokersInventory("BBCA")).data).toEqual([{ broker: "YP" }]);
    expect(n).toBe(2);
  });

  it("503 preparing after retries is DataPreparingError", async () => {
    let n = 0;
    const { c } = client(
      () => {
        n++;
        return err(503, "preparing", { "retry-after": "0" });
      },
      { maxRetries: 1 },
    );
    const e = await c.stocks.brokersInventory("BBCA").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DataPreparingError);
    expect((e as DataPreparingError).status).toBe(503);
    expect(n).toBe(2);
  });

  it.each([
    [400, "invalid_params", InvalidParamsError],
    [400, "invalid_param", InvalidParamsError],
    [403, "access_blocked", AccessBlockedError],
    [409, "idempotency_in_progress", IdempotencyInProgressError],
    [400, "range_too_large", RangeTooLargeError],
    [401, "unauthorized", UnauthorizedError],
    [402, "insufficient_credits", InsufficientCreditsError],
    [404, "symbol_not_found", SymbolNotFoundError],
    [404, "other", NotFoundError],
    [429, "rate_limited", RateLimitedError],
  ] as const)("maps %s %s to a typed error", async (status, code, Cls) => {
    const { c } = client(() => err(status, code), { maxRetries: 0 });
    const e = await c.stocks.quote("XXXX").catch((x) => x);
    expect(e).toBeInstanceOf(Cls);
    expect(e).toBeInstanceOf(APIError);
    expect(e.code).toBe(code);
    expect(e.requestId).toBe("req_9");
    expect(e.docsUrl).toBe("https://d");
  });

  it("keeps one Idempotency-Key across POST retries", async () => {
    const keys: string[] = [];
    let n = 0;
    const { c } = client((_u, init) => {
      keys.push((init.headers as Record<string, string>)["Idempotency-Key"]);
      expect(JSON.parse(String(init.body))).toEqual({ items: [] });
      return ++n === 1 ? err(500, "x") : ok({ status: "COMPLETE", results: [] });
    });
    await c.batch({ items: [] });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    await c.batch({ items: [] }, {}, { idempotencyKey: "mine" });
    expect(keys.at(-1)).toBe("mine");
  });

  it("keeps one Idempotency-Key across GET retries, new key per call", async () => {
    const keys: string[] = [];
    let n = 0;
    const { c } = client((_u, init) => {
      keys.push((init.headers as Record<string, string>)["Idempotency-Key"]);
      return ++n === 1 ? err(503, "x") : ok({});
    });
    await c.account.get();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    await c.account.get();
    expect(keys[2]).toBeTruthy();
    expect(keys[2]).not.toBe(keys[0]);
    await c.request("GET", "/account", undefined, undefined, { idempotencyKey: "mine" });
    expect(keys.at(-1)).toBe("mine");
  });

  it("304 is notModified", async () => {
    const { c } = client((_u, init) => {
      expect((init.headers as Record<string, string>)["If-None-Match"]).toBe('"abc"');
      return new Response(null, { status: 304, headers: { etag: '"abc"', "x-ptb-credits-charged": "0" } });
    });
    const r = await c.market.netFlow({}, { ifNoneMatch: '"abc"' });
    expect(r.notModified).toBe(true);
    expect(r.data).toBeNull();
    expect(r.billing.charged).toBe(0);
  });

  it("iterates every page with the same filters", async () => {
    const pages: Record<string, [string[], string | null]> = {
      "": [["a", "b"], "c1"],
      c1: [["c"], "c2"],
      c2: [["d"], null],
    };
    const seen: [string, string | null][] = [];
    const { c } = client((u) => {
      const cur = u.searchParams.get("cursor") ?? "";
      seen.push([cur, u.searchParams.get("date")]);
      const [rows, next] = pages[cur];
      return ok(rows, { next_cursor: next, has_more: next !== null });
    });
    const rows: unknown[] = [];
    for await (const r of c.stocks.tradesIter("BBCA", { date: "2026-11-26" })) rows.push(r);
    expect(rows).toEqual(["a", "b", "c", "d"]);
    expect(seen).toEqual([
      ["", "2026-11-26"],
      ["c1", "2026-11-26"],
      ["c2", "2026-11-26"],
    ]);
  });

  it("network errors retry then throw PTBConnectionError", async () => {
    const { c, fetch } = client(
      () => {
        throw new TypeError("fetch failed");
      },
      { maxRetries: 1 },
    );
    await expect(c.account.get()).rejects.toBeInstanceOf(PTBConnectionError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("batch exposes status and results without a data envelope", async () => {
    const body = {
      status: "COMPLETE",
      results: [{ id: "a", status: 200 }],
      billing: { credits_charged: 1, balance_after: 9 },
    };
    const { c } = client(
      () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }),
    );
    const r = await c.batch({ items: [{ id: "a", path: "/stocks/BBCA/quote" }] });
    expect(r.data).toEqual({ status: "COMPLETE", results: [{ id: "a", status: 200 }] });
    expect(r.billing.charged).toBe(1);
  });

  it("covers all 86 operations", () => {
    expect(Object.keys(OPERATIONS)).toHaveLength(86);
  });
});
