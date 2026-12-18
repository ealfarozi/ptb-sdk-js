import { describe, expect, it, vi } from "vitest";
import { PTB } from "../src/index.js";

function ok(data: unknown, meta: Record<string, unknown>) {
  return new Response(JSON.stringify({ data, meta, billing: { credits_charged: 5 }, request_id: "r" }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

// session of 2,500 trades: windows 1501-2500, 501-1500, 1-500
function live(url: URL) {
  const bs = url.searchParams.get("before_seq");
  const lw =
    bs === null
      ? { from_seq: 1501, to_seq: 2500, trades: 1000, has_older: true, next_before_seq: 1501 }
      : bs === "1501"
        ? { from_seq: 501, to_seq: 1500, trades: 1000, has_older: true, next_before_seq: 501 }
        : { from_seq: 1, to_seq: 500, trades: 500, has_older: false, next_before_seq: null };
  return ok([{ seq: lw.to_seq }], { live_window: { ...lw, session_trades: 2500 } });
}

function client(h: (u: URL, init: RequestInit) => Response) {
  const seen: URL[] = [];
  const keys: string[] = [];
  const fetch = vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(u));
    seen.push(url);
    keys.push(String((init?.headers as Record<string, string>)["Idempotency-Key"]));
    return h(url, init ?? {});
  });
  const c = new PTB({ apiKey: "ptbk_test_dummy", baseUrl: "https://api.test/v1", backoffBaseMs: 0, fetch });
  return { c, seen, keys };
}

describe("liveWindows", () => {
  it("follows next_before_seq over 3 windows", async () => {
    const { c, seen, keys } = client(live);
    const from: number[] = [];
    for await (const res of c.liveWindows(
      "/stocks/BBCA/trades",
      { date: "2026-12-18" },
      { maxPages: 10, idempotencyKey: "k" },
    )) {
      from.push(res.meta.live_window?.from_seq ?? -1);
    }
    expect(from).toEqual([1501, 501, 1]);
    expect(seen.map((u) => u.searchParams.get("before_seq"))).toEqual([null, "1501", "501"]);
    expect(
      seen.every((u) => u.searchParams.get("date") === "2026-12-18" && u.pathname === "/v1/stocks/BBCA/trades"),
    ).toBe(true);
    expect(keys).toEqual(["k:0", "k:1", "k:2"]);
  });

  it("stops at maxPages", async () => {
    const { c, seen } = client(live);
    let n = 0;
    for await (const _ of c.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 2 })) n++;
    expect(n).toBe(2);
    expect(seen).toHaveLength(2);
    const z = client(live);
    for await (const _ of z.c.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 0 })) {
    }
    expect(z.seen).toHaveLength(1);
  });

  it("yields a finished session once", async () => {
    const { c, seen } = client(() => ok([{ seq: 1 }], { next_cursor: "c1", has_more: true }));
    const got = [];
    for await (const res of c.liveWindows("/stocks/BBCA/trades", { date: "2026-12-17" }, { maxPages: 5 }))
      got.push(res);
    expect(got).toHaveLength(1);
    expect(got[0].meta.live_window).toBeUndefined();
    expect(seen).toHaveLength(1);
  });

  it("starts from a given before_seq", async () => {
    const { c, seen } = client(live);
    let n = 0;
    for await (const _ of c.liveWindows("/stocks/BBCA/trades", { before_seq: 1501 }, { maxPages: 5 })) n++;
    expect(n).toBe(2);
    expect(seen.map((u) => u.searchParams.get("before_seq"))).toEqual(["1501", "501"]);
  });
});
