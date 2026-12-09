import { describe, expect, it, vi } from "vitest";
import * as sdk from "../src/index.js";
import {
  APIError,
  InsufficientCreditsError,
  InvalidParamsError,
  NotFoundError,
  PTB,
  PTBConnectionError,
  SymbolNotFoundError,
  UnauthorizedError,
} from "../src/index.js";

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;

function client(h: Handler, extra: Record<string, unknown> = {}) {
  const fetch = vi.fn(async (u: string | URL | Request, init?: RequestInit) => h(new URL(String(u)), init ?? {}));
  const c = new PTB({ apiKey: "ptbk_test_secret", baseUrl: "https://api.test/v1", backoffBaseMs: 0, fetch, ...extra });
  return { c, fetch };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const apiErr = (status: number, code: string) =>
  json(
    {
      error: { code, message: `msg ${code}`, docs_url: `https://developers.papertobillion.com/errors#${code}` },
      request_id: "req_e",
    },
    status,
    { "x-request-id": "req_header" },
  );

const hdr = (init: RequestInit, k: string) => (init.headers as Record<string, string>)[k];

describe("error mapping", () => {
  const cases: [number, string, typeof APIError][] = [
    [400, "invalid_params", InvalidParamsError],
    [401, "unauthorized", UnauthorizedError],
    [402, "insufficient_credits", InsufficientCreditsError],
    [404, "not_found", NotFoundError],
    [404, "symbol_not_found", SymbolNotFoundError],
  ];
  for (const [status, code, Cls] of cases) {
    it(`${status} ${code} -> ${Cls.name} with docsUrl and requestId`, async () => {
      const { c } = client(() => apiErr(status, code));
      const e = (await c.stocks.quote("XXXX").catch((x: unknown) => x)) as APIError;
      expect(e).toBeInstanceOf(Cls);
      expect(e.status).toBe(status);
      expect(e.code).toBe(code);
      expect(e.message).toBe(`msg ${code}`);
      expect(e.docsUrl).toBe(`https://developers.papertobillion.com/errors#${code}`);
      expect(e.requestId).toBe("req_e");
      expect(String(e)).toContain("request_id=req_e");
    });
  }

  it("unknown code falls back to the status class; requestId from header", async () => {
    const { c } = client(() => json({ error: { code: "weird" } }, 404, { "x-request-id": "req_h" }));
    const e = (await c.stocks.quote("X").catch((x: unknown) => x)) as APIError;
    expect(e).toBeInstanceOf(NotFoundError);
    expect(e.code).toBe("weird");
    expect(e.requestId).toBe("req_h");
  });

  it("non-JSON error body keeps the text and still maps by status", async () => {
    const { c } = client(
      () => new Response("<html>bad gateway</html>", { status: 400, headers: { "content-type": "text/html" } }),
    );
    const e = (await c.stocks.quote("X").catch((x: unknown) => x)) as APIError;
    expect(e).toBeInstanceOf(InvalidParamsError);
    expect(e.message).toBe("HTTP 400");
    expect(e.body).toBe("<html>bad gateway</html>");
  });

  it("legacy data_preparing is no longer special-cased", async () => {
    const { c } = client(() => apiErr(409, "data_preparing"));
    const e = (await c.stocks.quote("X").catch((x: unknown) => x)) as APIError;
    expect(e.constructor).toBe(APIError);
  });
});

describe("responses", () => {
  it("non-JSON success body is returned as text", async () => {
    const { c } = client(() => new Response("plain", { status: 200, headers: { "content-type": "text/plain" } }));
    const r = await c.request("GET", "/x");
    expect(r.data).toBe("plain");
    expect(r.body).toBe("plain");
  });

  it("malformed JSON is returned as text instead of throwing", async () => {
    const { c } = client(() => new Response("{nope", { status: 200, headers: { "content-type": "application/json" } }));
    expect((await c.request("GET", "/x")).data).toBe("{nope");
  });

  it("billing is camelCase; raw body keeps the wire format", async () => {
    const wire = {
      data: { last: 1 },
      meta: {},
      billing: { credits_charged: 5, balance_after: 95, free: false, rule: "5/1000", trades_billed: 1000 },
    };
    const { c } = client(() => json(wire, 200, { "x-ptb-credits-charged": "5", "x-ptb-credits-remaining": "95" }));
    const r = await c.stocks.quote("BBCA");
    expect(r.billing).toEqual({
      charged: 5,
      remaining: 95,
      balanceAfter: 95,
      free: false,
      rule: "5/1000",
      tradesBilled: 1000,
    });
    expect(r.body).toEqual(wire);
  });

  it("billing falls back to headers when the body has none", async () => {
    const { c } = client(() =>
      json({ data: {} }, 200, { "x-ptb-credits-charged": "0", "x-ptb-credits-remaining": "7" }),
    );
    const r = await c.quota.estimate({ items: [{ id: "a", path: "/stocks/BBCA/quote" }] });
    expect(r.billing).toEqual({ charged: 0, remaining: 7 });
  });

  it("parses RateLimit-* headers", async () => {
    const { c } = client(() =>
      json({ data: {} }, 200, { "ratelimit-limit": "150", "ratelimit-remaining": "149", "ratelimit-reset": "42" }),
    );
    expect((await c.account.get()).rateLimit).toEqual({ limit: 150, remaining: 149, reset: 42 });
  });

  it("missing or garbage RateLimit headers are undefined", async () => {
    const { c } = client(() => json({ data: {} }, 200, { "ratelimit-limit": "abc" }));
    expect((await c.account.get()).rateLimit).toEqual({ limit: undefined, remaining: undefined, reset: undefined });
  });
});

describe("request options", () => {
  it("joins array params with commas", async () => {
    let url: URL | undefined;
    const { c } = client((u) => {
      url = u;
      return json({ data: [] });
    });
    await c.compare({ symbols: ["BBCA", "BBRI", "TLKM"], fields: ["last", "change_pct"] });
    expect(url?.searchParams.get("symbols")).toBe("BBCA,BBRI,TLKM");
    expect(url?.searchParams.get("fields")).toBe("last,change_pct");
  });

  it("times out each attempt and throws PTBConnectionError", async () => {
    const { c, fetch } = client(
      (_u, init) =>
        new Promise<Response>((_res, rej) => {
          init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
        }),
      { timeoutMs: 20, maxRetries: 1 },
    );
    await expect(c.account.get()).rejects.toBeInstanceOf(PTBConnectionError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("caller abort signal stops immediately without retry", async () => {
    const ctrl = new AbortController();
    const { c, fetch } = client(
      (_u, init) =>
        new Promise<Response>((_res, rej) => {
          init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
        }),
      { maxRetries: 3 },
    );
    const p = c.account.get({}, { signal: ctrl.signal });
    setTimeout(() => ctrl.abort(), 10);
    const e = await p.catch((x: unknown) => x);
    expect(e).not.toBeInstanceOf(PTBConnectionError);
    expect((e as Error).name).toBe("AbortError");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("raw() returns the unparsed Response with auth and options", async () => {
    let init: RequestInit = {};
    const { c } = client((_u, i) => {
      init = i;
      return new Response("a,b\n1,2", { status: 200, headers: { "content-type": "text/csv" } });
    });
    const res = await c.raw("GET", "/stocks/BBCA/trades", { date: "2026-12-01" }, { ifNoneMatch: '"e"' });
    expect(res).toBeInstanceOf(Response);
    expect(await res.text()).toBe("a,b\n1,2");
    expect(hdr(init, "Authorization")).toBe("Bearer ptbk_test_secret");
    expect(hdr(init, "If-None-Match")).toBe('"e"');
  });

  it("paginate forwards signal, ifNoneMatch (first page) and per-page idempotency keys", async () => {
    const ctrl = new AbortController();
    const seen: { inm?: string; idem?: string; aborted?: boolean }[] = [];
    const { c } = client((u, init) => {
      seen.push({ inm: hdr(init, "If-None-Match"), idem: hdr(init, "Idempotency-Key") });
      const cur = u.searchParams.get("cursor");
      return json({ data: [cur ?? "first"], meta: { next_cursor: cur ? null : "c1", has_more: !cur } });
    });
    const rows: unknown[] = [];
    for await (const r of c.stocks.tradesIter(
      "BBCA",
      {},
      { signal: ctrl.signal, ifNoneMatch: '"p0"', idempotencyKey: "k" },
    ))
      rows.push(r);
    expect(rows).toEqual(["first", "c1"]);
    expect(seen).toEqual([
      { inm: '"p0"', idem: "k:0" },
      { inm: undefined, idem: "k:1" },
    ]);
  });

  it("paginate passes the caller signal to every page", async () => {
    const ctrl = new AbortController();
    let pages = 0;
    const { c } = client(() => {
      pages++;
      if (pages === 2) ctrl.abort();
      return json({ data: [pages], meta: { next_cursor: "n", has_more: true } });
    });
    const rows: unknown[] = [];
    const err = await (async () => {
      for await (const r of c.stocks.tradesIter("BBCA", {}, { signal: ctrl.signal })) rows.push(r);
    })().catch((x: unknown) => x);
    expect(err).toBeDefined();
    expect(pages).toBe(2);
  });

  it("paginate ends on 304 for the first page", async () => {
    const { c } = client(() => new Response(null, { status: 304 }));
    const rows: unknown[] = [];
    for await (const r of c.stocks.tradesIter("BBCA", {}, { ifNoneMatch: '"x"' })) rows.push(r);
    expect(rows).toEqual([]);
  });
});

describe("public surface", () => {
  it("does not export internals", () => {
    for (const k of [
      "Transport",
      "buildEndpoints",
      "OPERATIONS",
      "errorFromResponse",
      "parseRetryAfter",
      "ERROR_CODES",
    ])
      expect(sdk).not.toHaveProperty(k);
  });

  it("does not expose the API key on the client", () => {
    const { c } = client(() => json({}));
    expect(JSON.stringify(c)).not.toContain("ptbk_test_secret");
    expect(Object.keys(c)).not.toContain("transport");
    expect((c as unknown as Record<string, unknown>).transport).toBeUndefined();
  });
});
