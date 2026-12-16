import { describe, expect, it, vi } from "vitest";
import { OPERATIONS } from "../src/endpoints.js";
import { PTB } from "../src/index.js";

type Seen = { method: string; url: URL; headers: Record<string, string>; body?: string };

function client() {
  const seen: Seen[] = [];
  const fetch = vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
    seen.push({
      method: String(init?.method),
      url: new URL(String(u)),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body as string | undefined,
    });
    return new Response(JSON.stringify({ data: null, meta: {}, request_id: "req_1" }), {
      status: 200,
      headers: { "content-type": "application/json", "x-ptb-credits-charged": "1" },
    });
  });
  const c = new PTB({ apiKey: "ptbk_test_dummy", baseUrl: "https://api.test/v1", backoffBaseMs: 0, fetch });
  return { c, seen };
}

const BODY = { symbol: "BBCA" };

describe("member features", () => {
  const cases: [string, (c: PTB) => Promise<unknown>, string, string, unknown][] = [
    ["updateWatchlist", (c) => c.me.updateWatchlist(BODY), "POST", "/me/watchlist", BODY],
    ["alerts", (c) => c.me.alerts({ symbol: "BBCA" }), "GET", "/me/alerts", undefined],
    ["createAlert", (c) => c.me.createAlert(BODY), "POST", "/me/alerts", BODY],
    ["updateAlert", (c) => c.me.updateAlert("a1", { action: "pause" }), "PATCH", "/me/alerts/a1", { action: "pause" }],
    ["deleteAlert", (c) => c.me.deleteAlert("a1"), "DELETE", "/me/alerts/a1", undefined],
    ["notifications", (c) => c.me.notifications(), "GET", "/me/notifications", undefined],
    [
      "markNotificationsRead",
      (c) => c.me.markNotificationsRead({ all: true }),
      "POST",
      "/me/notifications/read",
      { all: true },
    ],
    ["createEpisode", (c) => c.me.createEpisode({ mode: "blind" }), "POST", "/me/episodes", { mode: "blind" }],
    [
      "revealEpisode",
      (c) => c.me.revealEpisode("e1", { answer: "up" }),
      "POST",
      "/me/episodes/e1/reveal",
      { answer: "up" },
    ],
    ["journal", (c) => c.me.journal("theses/abc123"), "GET", "/me/journal/theses/abc123", undefined],
    ["createJournal", (c) => c.me.createJournal("notes", BODY), "POST", "/me/journal/notes", BODY],
    ["updateJournal", (c) => c.me.updateJournal("theses/abc123", BODY), "PUT", "/me/journal/theses/abc123", BODY],
    ["deleteJournal", (c) => c.me.deleteJournal("notes/n1"), "DELETE", "/me/journal/notes/n1", undefined],
    ["guide", (c) => c.guide.get(), "GET", "/guide", undefined],
    [
      "screenerBrokers",
      (c) => c.screener.brokers({ from: "2026-12-01", to: "2026-12-15" }),
      "GET",
      "/screener/brokers",
      undefined,
    ],
    ["extremeResults", (c) => c.reference.extremeResults(), "GET", "/reference/extreme-results", undefined],
  ];

  it.each(cases)("%s", async (_name, call, method, path, body) => {
    const { c, seen } = client();
    await call(c);
    const r = seen[0];
    expect(r.method).toBe(method);
    expect(r.url.pathname).toBe(`/v1${path}`);
    expect(r.headers["Idempotency-Key"]).toBeTruthy();
    if (body === undefined) expect(r.body).toBeUndefined();
    else {
      expect(JSON.parse(String(r.body))).toEqual(body);
      expect(r.headers["Content-Type"]).toBe("application/json");
    }
  });

  it("sends query params and a caller Idempotency-Key", async () => {
    const { c, seen } = client();
    await c.screener.brokers({ from: "2026-12-01", to: "2026-12-15" });
    expect(seen[0].url.searchParams.get("from")).toBe("2026-12-01");
    await c.me.createAlert(BODY, {}, { idempotencyKey: "alert-1" });
    expect(seen[1].headers["Idempotency-Key"]).toBe("alert-1");
  });

  it.each([
    "",
    "..",
    "theses/..",
    "../account",
    "theses//x",
    "/theses",
    "theses/",
    "a b",
    "theses/%2e%2e",
    "x?y=1",
    "x#y",
    "a".repeat(257),
  ])("rejects journal path %j", async (bad) => {
    const { c, seen } = client();
    await expect(async () => c.me.journal(bad)).rejects.toBeInstanceOf(TypeError);
    await expect(async () => c.me.updateJournal(bad, BODY)).rejects.toBeInstanceOf(TypeError);
    expect(seen).toHaveLength(0);
  });

  it("maps the new operations", () => {
    expect(OPERATIONS["PUT /me/journal/{path}"]).toBe("me.updateJournal");
    expect(OPERATIONS["GET /guide"]).toBe("guide.get");
  });
});
