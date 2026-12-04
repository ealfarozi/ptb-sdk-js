# PTB SDK for TypeScript / JavaScript

[![npm](https://img.shields.io/npm/v/ptb-sdk)](https://www.npmjs.com/package/ptb-sdk) [![CI](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml/badge.svg)](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

SDK resmi **PTB Public API**: data & analitik saham Bursa Efek Indonesia (REST + WebSocket).
Official TypeScript/JavaScript SDK for the **PTB Public API**: Indonesia Stock Exchange data & analytics (REST + WebSocket).

[Bahasa Indonesia](#bahasa-indonesia) · [English](#english) · Docs: https://developers.papertobillion.com

---

## Bahasa Indonesia

### Instalasi

```bash
npm install ptb-sdk
```

Node.js 18+ (memakai `fetch` bawaan). Paket ini ESM + CommonJS dan menyertakan tipe. WebSocket memakai paket `ws`.

### Mulai cepat

Simpan API key di environment. Jangan menulis key di kode, dan jangan memakainya di browser karena key akan terbuka ke publik.

```bash
export PTB_API_KEY=ptbk_live_...
```

```ts
import { PTB } from "ptb-sdk";

const ptb = new PTB(); // membaca PTB_API_KEY
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last);
console.log(q.billing.credits_charged, q.billing.balance_after); // blok billing
console.log(q.billing.headerCharged, q.billing.headerRemaining); // header X-PTB-Credits-*
```

### Semua endpoint

| Path | Method |
|---|---|
| `GET /stocks/{symbol}/trades` | `ptb.stocks.trades("BBCA", { date })` |
| `GET /stocks/{symbol}/brokers/summary` | `ptb.stocks.brokersSummary("BBCA", {...})` |
| `GET /market/net-flow` | `ptb.market.netFlow({...})` |
| `GET /indices/{code}` | `ptb.indices.get("IHSG", { interval: "1d" })` |
| `GET /compare` | `ptb.compare({ symbols: "BBCA,BBRI" })` |
| `POST /batch` | `ptb.batch({...})` |

Peta lengkap 69 operasi ada di `OPERATIONS`. Setiap method punya tipe `...Params` dan tipe `data` sendiri, misalnya `StocksSymbolTradesDataItem`.

### Paging

```ts
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26" })) {
  // mengikuti meta.next_cursor, 1.000 baris (1 Kredit) per halaman
}
```

Biaya 1 Kredit per halaman berlaku kecuali untuk data trade sesi hari ini (`trades`, `trades/summary`, `orderflow`, `big-trades`, `volume-profile`, `auction`, `flow-summary`, `pressure`): ditagih 5 Kredit per 1.000 trade yang belum dibayar (minimal 5 per request), dan trade yang sudah dibayar dipakai bersama per akun + saham + hari.

### Kredit, ETag, dan 304

```ts
const a = await ptb.market.netFlow();
const b = await ptb.market.netFlow({}, { ifNoneMatch: a.etag });
if (b.notModified) {
  // 304, 0 Kredit, data = null
}
```

`r.rateLimit` berisi `limit`, `remaining`, dan `reset`.

### Retry dan idempotency

Status 429, 5xx (termasuk 503 `preparing` saat data sedang disiapkan), dan error jaringan diulang otomatis (`maxRetries: 3`) dengan backoff eksponensial + jitter. `Retry-After` diikuti persis. Setiap `POST` membawa `Idempotency-Key` otomatis yang sama di setiap retry. Kunci sendiri bisa diberikan lewat `{ idempotencyKey }`.

### Error

`PTBError` → `APIError` (`status`, `code`, `message`, `docsUrl`, `requestId`, `retryAfter`) → `InvalidParamsError`, `RangeTooLargeError`, `UnauthorizedError`, `InsufficientCreditsError`, `NotFoundError`/`SymbolNotFoundError`, `RateLimitedError`, `DataPreparingError`, `ServerError`. Error jaringan dilempar sebagai `PTBConnectionError`.

```ts
try { await ptb.stocks.quote("XXXX"); }
catch (e) { if (e instanceof SymbolNotFoundError) console.log(e.code, e.requestId); }
```

### WebSocket

```ts
import { Stream } from "ptb-sdk";

const s = new Stream();
s.subscribe("trades", ["BBCA", "BBRI"]);
s.subscribe("trades", ["TLKM"], { backlog: 1000 }); // data awal: hanya 1.000 trade terakhir
s.subscribe("orderflow", ["BBCA"], { tf: "1m" });
for await (const m of s) {
  if (m.type === "event") console.log(m.symbol, m.seq, m.data);
}
```

Kalau koneksi putus, SDK menyambung ulang dengan backoff lalu `subscribe` lagi ke semua channel. Hanya channel `trades` yang di-`resume` dari `seq` terakhir per saham (trade yang dikirim ulang ditagih 5 Kredit per 1.000); channel lain cukup di-subscribe ulang dan melanjutkan dari data live. Tarif channel tercantum di `spec/asyncapi.json`; misalnya `picks` 1 Kredit per menit (satu langganan, tanpa `symbols`) dan `bookevents` 5 Kredit per detik per saham tanpa data awal dan tanpa resume. `ping` dikirim saat koneksi diam. Selain `for await`, bisa juga memakai callback `s.on(msg => ...)`.

### Lain-lain

- `ptb.raw("GET", "/market/eod", { date: "2026-11-26" })` mengembalikan `Response` mentah (tanpa parsing dan retry).
- `ptb.request("GET", "/path-baru")` memanggil endpoint yang belum ada di SDK.
- Opsi klien: `apiKey`, `baseUrl`, `timeoutMs`, `maxRetries`, `backoffBaseMs`, `backoffMaxMs`, `fetch`, `headers`. Env `PTB_BASE_URL` dan `PTB_STREAM_URL` juga dibaca.

Contoh lengkap ada di [`examples/`](examples).

---

## English

### Install

```bash
npm install ptb-sdk
```

Node.js 18+ (uses the built-in `fetch`). The package is ESM + CJS with bundled types and uses `ws` for WebSocket. Keep the key server-side.

### Quickstart

```ts
import { PTB } from "ptb-sdk";
const ptb = new PTB(); // reads PTB_API_KEY
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last, q.billing.credits_charged, q.billing.balance_after);
```

### Features

- **Every `/v1` endpoint** as a typed method (`ptb.stocks.*`, `ptb.market.*`, ...), with generated `...Params` and response types. `OPERATIONS` maps all 69 operations.
- **Paging:** `*Iter` async generators follow `meta.next_cursor` (1,000 rows and 1 Kredit per page). Exception: today's trade data (`trades`, `trades/summary`, `orderflow`, `big-trades`, `volume-profile`, `auction`, `flow-summary`, `pressure`) is billed 5 Kredit per 1,000 not-yet-paid trades (minimum 5 per request), shared per account + symbol + day.
- **Credits:** `r.billing` exposes the `billing` block plus `headerCharged`/`headerRemaining`. `r.rateLimit` is also available.
- **ETag:** `{ ifNoneMatch: r.etag }`. A 304 sets `notModified: true` and costs 0 Kredit.
- **Retries:** 429, 5xx (including 503 `preparing` while data is being prepared), and network errors use exponential backoff with jitter. `Retry-After` is honoured.
- **Idempotency:** automatic `Idempotency-Key` on every `POST`, stable across retries.
- **Typed errors** for every catalog code (`InsufficientCreditsError`, `RateLimitedError`, ...).
- **WebSocket:** `Stream` supports subscribe/unsubscribe/resume, auto-reconnect, and idle ping. Only `trades` is resumed from the last `seq` per symbol (resent trades cost 5 Kredit per 1,000); other channels are simply re-subscribed. Per-channel rates are listed in `spec/asyncapi.json` (e.g. `picks` costs 1 Kredit per minute; `bookevents` 5 Kredit per second per symbol, with no initial data and no resume). Read it with `for await` or `on()`.

See [`examples/`](examples).

---

## Development

```bash
npm ci
npx @stoplight/prism-cli@5.14.2 mock -p 4010 spec/openapi.json &   # mock server from the contract
PTB_MOCK_URL=http://127.0.0.1:4010 npm test
npm run lint && npm run build
npm run generate   # after spec/ changes
```

`src/endpoints.ts` is generated from `spec/openapi.json`. CI fails if it is out of date.

This SDK is a thin client only. It contains no PTB analytics logic. Market data is information, not investment advice.

## License

MIT
