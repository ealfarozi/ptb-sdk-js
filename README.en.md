**Bahasa / Language:** [Indonesia](README.md) · [English](README.en.md) · [繁體中文（香港）](README.zh-hk.md) · [简体中文](README.zh-cn.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

# PTB SDK for TypeScript / JavaScript

[![npm](https://img.shields.io/npm/v/ptb-sdk)](https://www.npmjs.com/package/ptb-sdk) [![CI](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml/badge.svg)](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Official TypeScript/JavaScript SDK for the **PTB Public API**: Indonesia Stock Exchange data & analytics (REST + WebSocket).

Docs: https://developers.papertobillion.com

---

### Install

```bash
npm install ptb-sdk
```

Node.js 18+ (uses the built-in `fetch`). The package is ESM + CommonJS and ships its types.

For WebSocket (`Stream`), also install `ws` (optional peer dependency, loaded on the first connection):

```bash
npm install ptb-sdk ws
```

### Quickstart

Keep the API key in the environment. Never write the key in code, and never use it in a browser, because the key would be exposed to the public.

```bash
export PTB_API_KEY=ptbk_live_...
```

```ts
import { PTB } from "ptb-sdk";

const ptb = new PTB(); // reads PTB_API_KEY
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last);
console.log(q.billing.charged, q.billing.remaining); // credits used & remaining (billing block + X-PTB-Credits-* headers)
console.log(q.body); // raw body exactly as sent by the server (snake_case)
```

### All endpoints

| Path | Method |
|---|---|
| `GET /stocks/{symbol}/trades` | `ptb.stocks.trades("BBCA", { date })` |
| `GET /stocks/{symbol}/brokers/summary` | `ptb.stocks.brokersSummary("BBCA", {...})` |
| `GET /market/net-flow` | `ptb.market.netFlow({...})` |
| `GET /indices/{code}` | `ptb.indices.get("IHSG", { interval: "1d" })` |
| `GET /compare` | `ptb.compare({ symbols: ["BBCA", "BBRI"] })` |
| `POST /quota/estimate` | `ptb.quota.estimate({ items: [{ id: "a", path: "/stocks/BBCA/trades", params: { date: "2026-11-27" } }] })` |
| `POST /batch` | `ptb.batch({ items: [...], max_credits: 50 })` |

The SDK covers 86 operations. Every method has its own `...Params` type and `data` type, for example `StocksSymbolTradesDataItem`.

Conventions:

- **Data fields from the server stay snake_case** (`r.data`, `r.meta`, `r.body`) because that is the API contract. SDK-owned objects (`r.billing`, `r.rateLimit`, options) use camelCase.
- **Dates and times are always ISO 8601 strings** (`"2026-12-01"`, `"2026-12-01T09:00:22+07:00"`, WIB) and will never be converted to `Date`. This is a permanent decision so the exchange time zone never shifts.
- **Required parameters** follow the API: `compare` and `radar.technical` require `symbols` (`compare` 2–5 codes, `radar.technical` max 50). List parameters (`symbols`, `fields`) accept a comma-separated string or an array.
- `batch` and `quota.estimate`: every item needs a unique `id`; `params` values must be strings. `r.data.status` is `COMPLETE`, `PARTIAL`, or `FAILED`; each `r.data.results[i]` contains `id`, `status`, `credits_charged`, then `data`/`meta` or `error`.

### Member features

`ptb.me.*` methods read and change the data of the account that owns the API key (Watchlist, Alert Autopilot, notifications, chart quiz, Journal), with the same access rules as the web app and MCP. An account whose Prime ended and that has no tokens gets 403 until renewed; Journal and quiz are for active Prime and staff only. 1 Kredit per hit; refused requests are not charged. Every Alert Autopilot notification costs 2 Play tokens, so `acceptCost: true` is required to create or resume one.

```ts
await ptb.me.updateWatchlist({ action: "add", symbols: ["BBCA", "TLKM"] });
await ptb.me.alerts({ symbol: "BBCA" });
await ptb.me.createAlert({ kind: "price", symbol: "BBCA", condition: "crossing_down",
  price: 7000, expiresDays: 7, acceptCost: true });
await ptb.me.notifications({ unreadOnly: true });
await ptb.me.journal("theses");                                // list theses
await ptb.me.updateJournal("theses/<id>", { reason: "..." });  // "/" allowed, ".." rejected
await ptb.guide.get();                                         // feature guide, 0 Kredit
```

A journal path may contain `/` (e.g. `theses/<id>`, `daily/2026-12-16`) and is sent unescaped. Empty, `.` and `..` segments, or characters other than letters, digits, `_`, `-`, `.`, are rejected with `TypeError` before any request. Other new endpoints: `screener.brokers`, `reference.extremeResults`.

### Paging

```ts
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26" })) {
  // follows meta.next_cursor, 1,000 rows (1 credit) per page
}
```

Request options are forwarded per page: `signal` to every page, `ifNoneMatch` only to the first page (a 304 ends the iteration with no rows), and `idempotencyKey` becomes `${key}:${page}`.

The cost of 1 credit per page applies except for today's session trade data (`trades`, `trades/summary`, `orderflow`, `big-trades`, `volume-profile`, `auction`, `flow-summary`, `pressure`): 5 credits per hit. One hit uses at most 1,000 trades (default the latest 1,000, or the latest inside `from_time`/`to_time`). Fetch older trades with `before_seq` = `meta.live_window.next_before_seq`, 5 credits per page. Repeat hits are charged in full even for the same trades. These pages do not use `next_cursor`, so the iterators do not follow them.

Other rates: trades, Order Flow, and Big Trade of a finished session cost 4 credits per page; `/market/eod` 10 credits per page; `/stocks/{symbol}/brokers/summary` 3 credits per hit. A 304 response is billed like a full response. WebSocket: `trades`/`orderflow`/`bigtrades`/`bookevents` 5 credits per second, `orderbook` 1 credit per second, `quote`/`index`/`picks` 1 credit per minute, `heatmap`/`market` 5 credits per minute; while subscribed, every full minute without data still costs at least 1 credit per channel per symbol, and a connection with no subscriptions is closed after 15 minutes (`idle_timeout`). Full rate list and credit plans: https://developers.papertobillion.com/docs/pricing

`ptb.liveWindows` walks today's session backwards one 1,000-trade window at a time and fills `before_seq` for you. **Each page costs 5 Kredit**, so `{ maxPages }` is required (below 1 means 1). It stops when `has_older` is false, `next_before_seq` is null, the cap is reached, or the response has no `live_window` (finished session: one response only).

```ts
for await (const res of ptb.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 3 })) {
  console.log(res.meta.live_window, res.data); // undefined = finished session
}
```

### Credits, ETag, and 304

```ts
const a = await ptb.market.netFlow();
const b = await ptb.market.netFlow({}, { ifNoneMatch: a.etag });
if (b.notModified) {
  // 304, data = null (billed like a full response)
}
```

`r.rateLimit` contains `limit`, `remaining`, and `reset`.

### Retry and idempotency

Status 429, 5xx (including 503 `preparing` while data is being prepared), HTTP 202 (also used by the server while preparing data), and network errors are retried automatically (`maxRetries: 3`) with exponential backoff + jitter. `Retry-After` is followed exactly. Every request (GET, POST, PUT, PATCH, DELETE) carries an automatic `Idempotency-Key` that stays the same on every retry. `{ signal }` aborts a request without retry; `timeoutMs` applies per attempt. You can pass your own key via `{ idempotencyKey }`.

### Errors

`PTBError` → `APIError` (`status`, `code`, `message`, `docsUrl`, `requestId`, `retryAfter`) → `InvalidParamsError`, `RangeTooLargeError`, `UnauthorizedError`, `InsufficientCreditsError`, `NotFoundError`/`SymbolNotFoundError`, `RateLimitedError`, `DataPreparingError`, `ServerError`. Network errors and timeouts are thrown as `PTBConnectionError`. The `ErrorCode` type lists the codes that have their own class.

```ts
try { await ptb.stocks.quote("XXXX"); }
catch (e) { if (e instanceof SymbolNotFoundError) console.log(e.code, e.requestId); }
```

### WebSocket

```ts
import { Stream } from "ptb-sdk";

const s = new Stream();
s.subscribe("trades", ["BBCA", "BBRI"]);
s.subscribe("trades", ["TLKM"], { backlog: 1000 }); // initial data: only the last 1,000 trades
s.subscribe("orderflow", ["BBCA"], { tf: "1m" });
for await (const m of s) {
  if (m.type === "event") console.log(m.symbol, m.seq, m.data);
}
```

If the connection drops, the SDK reconnects with backoff and then `subscribe`s again to every channel. Only the `trades` channel is `resume`d from the last `seq` per symbol (resent trades cost 5 credits per 1,000); other channels are simply re-subscribed and continue from live data. Channel rates are listed in `spec/asyncapi.json`; for example `picks` costs 1 credit per minute (one subscription, no `symbols`) and `bookevents` 5 credits per second per symbol, with no initial data and no resume. `ping` is sent while the connection is idle. Besides `for await`, you can also use the callback `s.on(msg => ...)`. With `maxReconnects`, the iterator rejects with `StreamError` (`code: "max_reconnects"`) after that limit; a rejected key yields a `StreamError` `unauthorized`. `s.connects` (read-only) counts successful connections.

### More

- `ptb.raw("GET", "/market/eod", { date: "2026-11-26" })` returns the raw `Response` (no parsing and no retry).
- `ptb.request("GET", "/path-baru")` calls an endpoint that is not in the SDK yet.
- Client options: `apiKey`, `baseUrl`, `timeoutMs`, `maxRetries`, `backoffBaseMs`, `backoffMaxMs`, `fetch`, `headers`, `userAgent`. The `PTB_BASE_URL` and `PTB_STREAM_URL` env vars are also read. The key cannot be read back from the client object.
- Upgrading from 0.2.x: see the [CHANGELOG](CHANGELOG.md#030--unreleased).

Full examples are in [`examples/`](examples).

---

## Development

```bash
npm ci
npx @stoplight/prism-cli@5.14.2 mock -p 4010 spec/openapi.json &   # mock server from the contract
PTB_MOCK_URL=http://127.0.0.1:4010 npm test
npm run lint && npm run build
npm run generate   # after spec/ changes
```

`src/version.ts` is generated from `package.json` (`npm run build` and `npm version` refresh it; a test checks they match).

`src/endpoints.ts` is generated from `spec/openapi.json`. CI fails if it is out of date.

This SDK is a thin client only. It contains no PTB analytics logic. Market data is information, not investment advice.

## License

MIT
