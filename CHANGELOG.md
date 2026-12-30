# Changelog

## 0.7.0 — 2026-12-30

- `market.netFlow` takes `from` and `to` (YYYY-MM-DD, up to 370 days, instead of `date`): Aggressive Buy (HAKA), Aggressive Sell (HAKI), auction value and Big Trade counts of every session in the range, today's included, summed per stock. New fields: `sessions`, `first_session`, `last_session`, `missing_sessions` (sessions whose data is not ready and is therefore not summed yet) and `rows[].sessions_traded`. Still 1 Kredit per hit.
- Docs: descriptions of the chart quiz endpoints (`/me/episodes`) synced with the API.

## 0.6.0 — 2026-12-30

- Parameters now match exactly what the API reads:
  - Added: `limit`/`cursor` on daily and per-minute series (`/market/foreign-flow`, `/reference/calendar`; already present on OHLCV, stock foreign flow, index candles, pressure and broker inventory, where the API now applies them), `from`/`to` on both quadrants and `/picks/stats`, `order` on `/account/usage`, and the filters of `/stocks/{symbol}/scripless` (`event_type`, `min_lots`, `min_pct_outstanding`, `sort`, `order`).
  - `/radar/technical` reads `date`, so past sessions work.
  - Removed parameters the API never read, so they only looked like they worked: `fields` everywhere except `/market/eod` and `/stocks/{symbol}/trades`, `sector` on `/market/eod`, `date` on broker flow, `period` on stock foreign flow, `limit`/`cursor` on volume profile. Remove them from your calls when upgrading; results do not change.
- Docs: `GET /stocks/{symbol}/quote`: `board_type` can now be `acceleration` (Papan Akselerasi), whose `ara`/`arb` are 10% up/down; on the Acceleration and Special Monitoring boards, prices of Rp1–10 move at most Rp1. The regular board `arb` text now says 7%.

## 0.5.1 — 2026-12-22

- Docs only, no API or behaviour change. Pricing text matches the current PTB Developers rules: a 304 (ETag match) is billed like a full response (README, docstrings, `etag` example, and spec no longer say "0 Kredit"); README lists the other REST rates (finished-session trades/Order Flow/Big Trade 4 Kredit per page, `/market/eod` 10 per page, broker summary 3 per hit), WebSocket per-second/per-minute rates, the minimum 1 Kredit per minute per channel per symbol while subscribed, and the 15-minute `idle_timeout`, with a link to https://developers.papertobillion.com/docs/pricing.
- `batch` item limits now use the current plan names: Starter 10, Builder 25, Scale 50, Business 100.
- Spec synced with the PTB Public API (adds `x-codeSamples`).

## 0.5.0 — 2026-12-21

- Field names that say their data basis (old names stay as aliases, nothing removed):
  - Foreign Investor (investor type on each trade): `foreign_investor_buy`/`_sell`/`_net` (EOD, foreign flow per stock and per symbol, trades `investors`), `foreign_investor_today`/`_week`/`_month`/`_history` (market flow), `foreignInvestorNet`/`foreignInvestorNet5` (episodes).
  - Foreign Broker (FOREIGN_BROKER list, by ownership of the securities firm): `is_foreign_broker` (brokers summary/flow/top, reference brokers), `foreign_broker_net`/`non_foreign_broker_net` (brokers flow), `isBestBrokerForeignBroker` (screener).
- Docs say "Foreign Investor" or "Foreign Broker" instead of a bare "foreign/asing". `GET /brokers/foreign` is the Foreign Broker list and is not the basis of foreign flow.

- `stocks.ohlcv`: `interval` now accepts `1w` (weekly) and `1mo` (monthly) besides `1d`. Weekly/monthly rows add `start` (first trading day) and `days` (trading days); `date` is the period's last trading day, `prev` the close before it, `value` the sum over the period. Range per request: up to 730 days (1w) or 1,830 days (1mo). Spec synced with the PTB Public API.

## 0.4.3 — 2026-12-18

- New `ptb.liveWindows(path, params, { maxPages, signal?, idempotencyKey?, ifNoneMatch? })` async generator of `PTBResponse<T>` that walks today's session backwards over `meta.live_window`, setting `before_seq = next_before_seq` on each request. Every page is a 5 Kredit hit, so `maxPages` is required (values below 1 mean 1). Stops when `has_older` is false, `next_before_seq` is null, the cap is reached, or the response has no `live_window` (finished session: that one response is yielded). New exported type `LiveWindowsOptions`.

## 0.4.2 — 2026-12-17

- Live REST billed per hit: today's session on `trades`, `trades/summary`, `orderflow`, `big-trades`, `volume-profile`, `auction`, `flow-summary` and `pressure` costs a flat 5 Kredit per hit and uses at most 1,000 trades (default the latest; or the latest inside `from_time`/`to_time`). Repeat hits are charged in full; there is no more "already paid" deduction. Book events today: 5 Kredit per hit. Finished sessions stay 1 Kredit per page; WebSocket is unchanged.
- New optional query parameter `before_seq` on those 8 endpoints: pass `meta.live_window.next_before_seq` to fetch the next older 1,000 trades (5 Kredit per page). The iterators follow `next_cursor` only and do not follow `before_seq`.
- New `Meta.live_window` (type `LiveWindow`) for `meta.live_window` = `{from_seq, to_seq, trades, session_trades, has_older, next_before_seq}`.
- `Billing.tradesBilled` is deprecated: the API no longer sends `billing.trades_billed`.
- Spec synced with the Public API of 2026-12-17: `cursor` on `/market/premarket-auction` and `/indices/activity`; WebSocket snapshot descriptions (max 1,000 rows per message).

## 0.4.1 — 2026-12-16

- Spec synced: member history has no time window anymore (every stored day); one request returns at most 1,000 rows, and daily per-broker/stock series take at most 180 days per request. Endpoint descriptions updated.

## 0.4.0 — 2026-12-16

- Spec synced with the Public API of 2026-12-16: 16 new operations.
- Member features (`/me`), for the account that owns the API key and with the same access rules as the web app and MCP: an account whose Prime ended and that has no tokens gets 403 until renewed; Journal and quiz are for active Prime and staff only. 1 Kredit per hit; refused requests are not charged.
  - Watchlist: `me.updateWatchlist(body)`.
  - Alert Autopilot: `me.alerts()`, `me.createAlert(body)`, `me.updateAlert(id, body)`, `me.deleteAlert(id)`.
  - Notifications: `me.notifications()`, `me.markNotificationsRead(body)`.
  - Chart quiz: `me.createEpisode(body)`, `me.revealEpisode(id, body)`.
  - Journal: `me.journal(path)`, `me.createJournal(path, body)`, `me.updateJournal(path, body)`, `me.deleteJournal(path)`. `path` may contain `/` (e.g. `theses/<id>`) and is sent unescaped; empty, `.` and `..` segments and characters other than letters, digits, `_`, `-`, `.` throw `TypeError` before any request.
- `guide.get()` (`GET /guide`, 0 Kredit), `screener.brokers({ from, to })`, `reference.extremeResults()`.
- PUT/PATCH/DELETE operations; `Content-Type: application/json` is also sent for PUT and PATCH. Writes take `{ idempotencyKey }` in the options (generated automatically when omitted, reused across retries).
- New typed errors: `AccessBlockedError` (403 `access_blocked`) and `IdempotencyInProgressError` (409 `idempotency_in_progress`).
- The legacy code `invalid_param` maps to `InvalidParamsError`.

## 0.3.0 — 2026-12-09

Pre-1.0 breaking release: a smaller public surface and one consistent shape for SDK-owned objects.
Server data (`r.data`, `r.meta`) keeps the API's snake_case wire format; objects the SDK builds are camelCase.

Breaking changes:

- `r.billing` is now camelCase and merges body + headers: `{ charged, remaining, balanceAfter, free, rule, tradesBilled }`.
  Removed: `credits_charged`, `balance_after`, `headerCharged`, `headerRemaining`. `charged` is `billing.credits_charged`,
  else the `X-PTB-Credits-Charged` header; `remaining` is the `X-PTB-Credits-Remaining` header, else `balance_after`.
  The untouched server body is available as the new `r.body`.
- No longer exported: `Transport`, `buildEndpoints`, `OPERATIONS`, `errorFromResponse`, `parseRetryAfter`, `ERROR_CODES`.
  Endpoint classes (`StocksAPI`, ...) and all `...Params`/`...Data` types are still exported as types. New `ErrorCode` union type.
- `PTB.transport` is gone (it exposed the API key); the client keeps its transport in a private field and the key is no
  longer readable from the client.
- The legacy `data_preparing` error code is no longer mapped (the server sends `preparing`, HTTP 503). HTTP 202, which the
  server uses while data is being prepared, is still retried and maps to `DataPreparingError` if retries run out.
- `ws` moved from `dependencies` to an optional `peerDependency`. Install it (`npm install ws`) to use `Stream`; it is
  loaded lazily on the first connect and a missing package fails with a clear `PTBError`.
- `Stream.connects` is a readonly getter.
- `Stream` giving up after `maxReconnects` now rejects the iterator with `StreamError` (code `max_reconnects`) instead of a
  plain `PTBError`; a pending `for await` rejects instead of ending silently.
- `batch()` and `quota.estimate()` take typed bodies (`BatchBody`, `QuotaEstimateBody`, items `BatchItemRequest` with
  string-only `params`, which is what the server accepts). `batch()` returns `BatchData` (`status`: COMPLETE | PARTIAL |
  FAILED, typed `results`).

Other changes:

- Iterators (`*Iter`) forward request options: `signal` to every page, `ifNoneMatch` to the first page (a 304 ends the
  iteration), and `idempotencyKey` as `${key}:${page}`. Previously only `signal` was forwarded.
- A request stops before the next attempt once the caller's `signal` is aborted.
- Comma-separated parameters (`symbols`, `fields`, ...) also accept `string[]`.
- `VERSION` is generated from `package.json` (it said 0.2.4 in 0.2.5 and 0.2.6, which also went into the `User-Agent`).
- `GET /brokers/top` as `brokers.top()` (70 operations).
- Tests for error mapping, timeouts and abort, `raw()`, array params, rate-limit headers, non-JSON bodies, paginate
  options, `Stream` give-up, the public surface and the version.

## 0.2.6 — 2026-12-08

- New: `GET /brokers/top` (most active brokers: largest buy + sell value over the last 1, 5 or 20 exchange days; `type`
  all/foreign/domestic, `limit` up to 20) as `brokers.top()`. 70 operations.
- Note: `VERSION` (and the `User-Agent`) still reported 0.2.4.

## 0.2.5 — 2026-12-04

- Fix: every request, GET included, sends an `Idempotency-Key`, generated once per call and reused on its retries
  (a caller-supplied key wins).
- Regenerated from the final contract (`idempotency_key_used`, picks for Prime, book events).
- Note: `VERSION` (and the `User-Agent`) still reported 0.2.4.

## 0.2.4 — 2026-12-04

- Fix: the server signals "data is being prepared" with HTTP 503 and error code `preparing`. This now maps to `DataPreparingError` (still retried like any 503); the legacy HTTP 202 `data_preparing` is still accepted.
- Spec: `spec/asyncapi.json` synced (picks 1 Kredit per minute; bookevents without initial data or resume; resume only on `trades`; `delta_pct`/`vwap` are numbers).
- README: retry note and WebSocket rates updated.

## 0.2.2 / 0.2.3 — 2026-12-04

- Synced with the 4 Dec 2026 contract: `reference`/`watchlist` are paid, `picks` WebSocket 1 Kredit per minute,
  and `limit`/`cursor` paging is back on `stocks.heatmap` (with `stocks.heatmapIter`) and `limit`/`cursor` on `stocks.bookEvents`.
  This reverts the heatmap part of the 0.2.1 removal below. 0.2.3 only re-released 0.2.2.

## 0.2.1 — 2026-12-03

Synced with the current PTB Public API contract (69 operations).

- New: `GET /brokers/foreign` (Foreign Broker list) as `brokers.foreign`.
- New: `date` parameter on `stocks.orderbook`.
- Breaking: parameters the server never supported have been removed (the server ignored them):
  - `format` on every endpoint (the API returns JSON only; no CSV).
  - `use_net` on `brokers.stalker`; `from`/`to`/`metrics` on `compare`; `since` on `indices.ihsgFlow`;
    `from`/`to`/`sort` on `market.foreignFlowStocks`; `board` on `market.mostActive` and `stocks.trades`;
    `date`/`only_conversions` on `market.scripless`; `days`/`month` on `picks.stats`; `group_by` on
    `stocks.brokersSummary`; `from`/`to`/`sort`/`order` on `stocks.corporateActions`; `big`/`days` on
    `stocks.orderflow`; `include` on `stocks.profile`; `view` on `stocks.scripless`; `indicators` on
    `stocks.technical`; `days`/`mode`/`tick` on `stocks.volumeProfile`.
  - `limit`/`cursor` on `stocks.heatmap` (REST heatmap served finished sessions only, in one response).
    Re-added in 0.2.2 when the API started paging heatmap; the current contract has them.
- Breaking: enums narrowed to what the server accepts: `stocks.ohlcv` interval `1d` only; `indices.get` interval
  `1d` or `1m`; `board` is `RG`, `NG` or `TN` (no `ALL`) on `market.eod` and `stocks.ohlcv`; `indices.ihsgFlow`
  step 60 to 3600 seconds.
- Default `order` is `desc` on every endpoint except `market.eod` (`asc`).
- Response shapes follow the contract: several list endpoints (reference, indices, radar, rankings, most-active)
  now return arrays; `market.bubbles`, `market.netFlow`, `indices.ihsgFlow`, `stocks.bigTrades`,
  `stocks.volumeProfile` and `brokers.stalker` return one object, so their cursor iterators were removed
  (as were the iterators for `stocks.heatmap` and `stocks.scripless`);
  `reference.stocks` gained an iterator.
- Generator: response fields the contract types as `integer` but documents as decimals (`change_pct` on OHLCV,
  most-active and pre-market auction, `delta_pct`/`vwap` on order flow and big trades, `pct_outstanding`, sector
  `pressure`) are typed as floating-point numbers, so real responses decode correctly.
- WebSocket: automatic resume after reconnect is sent only for `trades`, the only channel the server can resume
  (it answered `invalid_resume` for the others). Other channels are re-subscribed and continue from live data.
  `Stream.resume()` on another channel throws.
- Fix: `batch()` now exposes `status` and `results` in `r.data` (the batch response has no `data` envelope, so `r.data` was always `null`).
- Docs: today's trade data is billed 5 credits per 1,000 unpaid trades (min 5 per request), shared per
  account + symbol + day; resume costs 5 credits per 1,000 resent trades; CSV mention removed.

## 0.2.0 — 2026-12-02

Synced with the current PTB Public API contract (68 operations).

- Breaking: removed `market.extremeResults`, `brokers.inventory`, `screeners.broker` (and the `screeners` namespace). The API never served them (404); they are not part of the public API.
- New `board` parameter on market and per-stock foreign flow: `RG` (default), `NG` or `ALL` (RG + NG, matches the web's daily net).
  Broker endpoints accept `board=RG` only and report `meta.board`.
- `market.foreign-flow` now documents `today`/`weekly`/`monthly`/`period` objects with `net_regular` and `net_nego`.
- Updated response fields for `account.usage`, `market.flow`, `market.action`, `market.premarket-auction`,
  `market.scripless/top` (limit max 100) and `indices.activity`; contract updates for `market.bubbles` (`date`),
  `market.net-flow` and `stocks.book-events`.

## 0.1.1

- Release via npm Trusted Publishing (OIDC) with provenance; no code changes.

## 0.1.0 — 2026-11-30

- First version, generated from the PTB Public API contract (OpenAPI 1.0.0, AsyncAPI 1.0.0).
- Typed client for all 71 `/v1` operations, cursor paging iterators, retries with backoff honouring `Retry-After`,
  automatic `Idempotency-Key` for POST, billing block and credit headers, typed errors for the error catalog.
- WebSocket client for `/v1/stream` with subscribe/unsubscribe/resume and automatic reconnect.
