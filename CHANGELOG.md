# Changelog

## Unreleased

- New: `GET /brokers/top` (broker teraktif: largest buy + sell value over the last 1, 5 or 20 exchange days; `type` all/foreign/domestic, `limit` up to 20) as `brokers.top()`. 70 operations.

## 0.2.4 — 2026-12-04

- Fix: the server signals "data is being prepared" with HTTP 503 and error code `preparing`. This now maps to `DataPreparingError` (still retried like any 503); the legacy HTTP 202 `data_preparing` is still accepted.
- Spec: `spec/asyncapi.json` synced (picks 1 Kredit per minute; bookevents without initial data or resume; resume only on `trades`; `delta_pct`/`vwap` are numbers).
- README: retry note and WebSocket rates updated.

## 0.2.1 — 2026-12-03

Synced with the current PTB Public API contract (69 operations).

- New: `GET /brokers/foreign` (foreign broker list) as `brokers.foreign`.
- New: `date` parameter on `stocks.orderbook`.
- Breaking: parameters the server never supported have been removed (the server ignored them):
  - `format` on every endpoint (the API returns JSON only; no CSV).
  - `use_net` on `brokers.stalker`; `from`/`to`/`metrics` on `compare`; `since` on `indices.ihsgFlow`;
    `from`/`to`/`sort` on `market.foreignFlowStocks`; `board` on `market.mostActive` and `stocks.trades`;
    `date`/`only_conversions` on `market.scripless`; `days`/`month` on `picks.stats`; `group_by` on
    `stocks.brokersSummary`; `from`/`to`/`sort`/`order` on `stocks.corporateActions`; `big`/`days` on
    `stocks.orderflow`; `include` on `stocks.profile`; `view` on `stocks.scripless`; `indicators` on
    `stocks.technical`; `days`/`mode`/`tick` on `stocks.volumeProfile`.
  - `limit`/`cursor` on `stocks.heatmap` (REST heatmap serves finished sessions only, in one response).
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
