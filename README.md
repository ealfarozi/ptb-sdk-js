**Bahasa / Language:** [Indonesia](README.md) · [English](README.en.md) · [繁體中文（香港）](README.zh-hk.md) · [简体中文](README.zh-cn.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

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

Node.js 18+ (memakai `fetch` bawaan). Paket ini ESM + CommonJS dan menyertakan tipe.

Untuk WebSocket (`Stream`), pasang juga `ws` (peer dependency opsional, dimuat saat koneksi pertama):

```bash
npm install ptb-sdk ws
```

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
console.log(q.billing.charged, q.billing.remaining); // Kredit terpakai & sisa (blok billing + header X-PTB-Credits-*)
console.log(q.body); // body mentah persis dari server (snake_case)
```

### Semua endpoint

| Path | Method |
|---|---|
| `GET /stocks/{symbol}/trades` | `ptb.stocks.trades("BBCA", { date })` |
| `GET /stocks/{symbol}/brokers/summary` | `ptb.stocks.brokersSummary("BBCA", {...})` |
| `GET /market/net-flow` | `ptb.market.netFlow({...})` |
| `GET /indices/{code}` | `ptb.indices.get("IHSG", { interval: "1d" })` |
| `GET /compare` | `ptb.compare({ symbols: ["BBCA", "BBRI"] })` |
| `POST /quota/estimate` | `ptb.quota.estimate({ items: [{ id: "a", path: "/stocks/BBCA/trades", params: { date: "2026-11-27" } }] })` |
| `POST /batch` | `ptb.batch({ items: [...], max_credits: 50 })` |

SDK mencakup 86 operasi. Setiap method punya tipe `...Params` dan tipe `data` sendiri, misalnya `StocksSymbolTradesDataItem`.

Konvensi:

- **Field data dari server tetap snake_case** (`r.data`, `r.meta`, `r.body`) karena itu kontrak API. Objek buatan SDK (`r.billing`, `r.rateLimit`, opsi) memakai camelCase.
- **Tanggal dan waktu selalu string ISO 8601** (`"2026-12-01"`, `"2026-12-01T09:00:22+07:00"`, WIB) dan tidak akan diubah menjadi `Date`. Ini keputusan permanen supaya zona waktu bursa tidak bergeser.
- **Parameter wajib** mengikuti API: `compare` dan `radar.technical` wajib `symbols` (`compare` 2–5 kode, `radar.technical` maks 50). Parameter berisi daftar (`symbols`, `fields`) menerima string dipisah koma atau array.
- `batch` dan `quota.estimate`: setiap item wajib `id` unik; nilai `params` harus string. `r.data.status` bernilai `COMPLETE`, `PARTIAL`, atau `FAILED`; tiap `r.data.results[i]` berisi `id`, `status`, `credits_charged`, lalu `data`/`meta` atau `error`.

### Fitur member

Method `ptb.me.*` membaca dan mengubah data milik akun pemilik API key (Watchlist, Alert Autopilot, notifikasi, kuis chart, Jurnal), dengan aturan akses yang sama seperti web dan MCP. Akun yang Prime-nya berakhir dan tidak punya token ditolak 403 sampai diperpanjang; Jurnal dan kuis hanya untuk Prime aktif dan staf. Biaya 1 Kredit per hit; permintaan yang ditolak tidak dipotong. Setiap notifikasi Alert Autopilot memotong 2 token Play, jadi `acceptCost: true` wajib saat membuat atau mengaktifkan lagi.

```ts
await ptb.me.updateWatchlist({ action: "add", symbols: ["BBCA", "TLKM"] });
await ptb.me.alerts({ symbol: "BBCA" });
await ptb.me.createAlert({ kind: "price", symbol: "BBCA", condition: "crossing_down",
  price: 7000, expiresDays: 7, acceptCost: true });
await ptb.me.notifications({ unreadOnly: true });
await ptb.me.journal("theses");                                // daftar tesis
await ptb.me.updateJournal("theses/<id>", { reason: "..." });  // "/" boleh, ".." ditolak
await ptb.guide.get();                                         // panduan fitur, 0 Kredit
```

Path jurnal boleh berisi `/` (mis. `theses/<id>`, `daily/2026-12-16`) dan dikirim tanpa di-escape. Segmen kosong, `.`, `..`, atau karakter selain huruf, angka, `_`, `-`, `.` ditolak dengan `TypeError` sebelum request dikirim. Endpoint baru lain: `screener.brokers`, `reference.extremeResults`.

### Paging

```ts
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26" })) {
  // mengikuti meta.next_cursor, 1.000 baris (1 Kredit) per halaman
}
```

Opsi request diteruskan per halaman: `signal` ke semua halaman, `ifNoneMatch` hanya ke halaman pertama (304 mengakhiri iterasi tanpa baris), dan `idempotencyKey` menjadi `${key}:${halaman}`.

Biaya 1 Kredit per halaman berlaku kecuali untuk data trade sesi hari ini (`trades`, `trades/summary`, `orderflow`, `big-trades`, `volume-profile`, `auction`, `flow-summary`, `pressure`): 5 Kredit per hit. Satu hit memakai maksimal 1.000 trade (default 1.000 trade terakhir, atau yang terakhir di dalam `from_time`/`to_time`). Trade lebih lama diambil dengan `before_seq` = `meta.live_window.next_before_seq`, 5 Kredit per halaman. Hit ulang tetap ditagih penuh walau trade-nya sama. Halaman ini tidak lewat `next_cursor`, jadi `*Iter`/`*_iter` tidak mengikutinya.

Tarif lain: trade, Order Flow, dan Big Trade sesi yang sudah selesai 4 Kredit per halaman; `/market/eod` 10 Kredit per halaman; `/stocks/{symbol}/brokers/summary` 3 Kredit per hit. Respons 304 ditagih seperti respons penuh. WebSocket: `trades`/`orderflow`/`bigtrades`/`bookevents` 5 Kredit per detik, `orderbook` 1 Kredit per detik, `quote`/`index`/`picks` 1 Kredit per menit, `heatmap`/`market` 5 Kredit per menit; selama berlangganan, setiap menit penuh tanpa data tetap ditagih minimal 1 Kredit per channel per saham, dan koneksi tanpa langganan ditutup setelah 15 menit (`idle_timeout`). Daftar tarif lengkap dan paket Kredit: https://developers.papertobillion.com/docs/pricing

`ptb.liveWindows` menelusuri sesi hari ini mundur per jendela 1.000 trade dengan mengisi `before_seq` otomatis. **Setiap halaman 5 Kredit**, jadi batas `{ maxPages }` wajib diisi (di bawah 1 dianggap 1). Berhenti saat `has_older` false, `next_before_seq` null, batas tercapai, atau respons tanpa `live_window` (sesi selesai: satu respons saja).

```ts
for await (const res of ptb.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 3 })) {
  console.log(res.meta.live_window, res.data); // undefined = sesi selesai
}
```

### Kredit, ETag, dan 304

```ts
const a = await ptb.market.netFlow();
const b = await ptb.market.netFlow({}, { ifNoneMatch: a.etag });
if (b.notModified) {
  // 304, data = null (ditagih seperti respons penuh)
}
```

`r.rateLimit` berisi `limit`, `remaining`, dan `reset`.

### Retry dan idempotency

Status 429, 5xx (termasuk 503 `preparing` saat data sedang disiapkan), HTTP 202 (server juga memakainya saat data disiapkan), dan error jaringan diulang otomatis (`maxRetries: 3`) dengan backoff eksponensial + jitter. `Retry-After` diikuti persis. Setiap request (GET, POST, PUT, PATCH, DELETE) membawa `Idempotency-Key` otomatis yang sama di setiap retry. `{ signal }` membatalkan request tanpa retry; `timeoutMs` berlaku per percobaan. Kunci sendiri bisa diberikan lewat `{ idempotencyKey }`.

### Error

`PTBError` → `APIError` (`status`, `code`, `message`, `docsUrl`, `requestId`, `retryAfter`) → `InvalidParamsError`, `RangeTooLargeError`, `UnauthorizedError`, `InsufficientCreditsError`, `AccessBlockedError` (403), `IdempotencyInProgressError` (409), `NotFoundError`/`SymbolNotFoundError`, `RateLimitedError`, `DataPreparingError`, `ServerError`. Error jaringan dan timeout dilempar sebagai `PTBConnectionError`. Tipe `ErrorCode` berisi kode yang punya kelas sendiri.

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

Kalau koneksi putus, SDK menyambung ulang dengan backoff lalu `subscribe` lagi ke semua channel. Hanya channel `trades` yang di-`resume` dari `seq` terakhir per saham (trade yang dikirim ulang ditagih 5 Kredit per 1.000); channel lain cukup di-subscribe ulang dan melanjutkan dari data live. Tarif channel tercantum di `spec/asyncapi.json`; misalnya `picks` 1 Kredit per menit (satu langganan, tanpa `symbols`) dan `bookevents` 5 Kredit per detik per saham tanpa data awal dan tanpa resume. `ping` dikirim saat koneksi diam. Selain `for await`, bisa juga memakai callback `s.on(msg => ...)`. Dengan `maxReconnects`, iterator ditolak dengan `StreamError` (`code: "max_reconnects"`) setelah batas itu; key ditolak memberi `StreamError` `unauthorized`. `s.connects` (hanya-baca) menghitung koneksi yang berhasil.

### Lain-lain

- `ptb.raw("GET", "/market/eod", { date: "2026-11-26" })` mengembalikan `Response` mentah (tanpa parsing dan retry).
- `ptb.request("GET", "/path-baru")` memanggil endpoint yang belum ada di SDK.
- Opsi klien: `apiKey`, `baseUrl`, `timeoutMs`, `maxRetries`, `backoffBaseMs`, `backoffMaxMs`, `fetch`, `headers`, `userAgent`. Env `PTB_BASE_URL` dan `PTB_STREAM_URL` juga dibaca. Key tidak bisa dibaca kembali dari objek klien.
- Upgrade dari 0.2.x: lihat [CHANGELOG](CHANGELOG.md#030--unreleased).

Contoh lengkap ada di [`examples/`](examples).

---

## English

### Install

```bash
npm install ptb-sdk
```

Node.js 18+ (uses the built-in `fetch`). The package is ESM + CJS with bundled types. For WebSocket (`Stream`) also install `ws` (optional peer dependency, loaded on first connect): `npm install ptb-sdk ws`. Keep the key server-side.

### Quickstart

```ts
import { PTB } from "ptb-sdk";
const ptb = new PTB(); // reads PTB_API_KEY
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last, q.billing.charged, q.billing.remaining);
```

### Features

- **Every `/v1` endpoint** as a typed method (`ptb.stocks.*`, `ptb.market.*`, ...), with generated `...Params` and response types (86 operations). List parameters (`symbols`, `fields`) accept a comma-separated string or an array. Required parameters follow the API (e.g. `symbols` on `compare` and `radar.technical`).
- **Conventions:** server data (`r.data`, `r.meta`, raw `r.body`) keeps the API's snake_case; SDK-owned objects (`r.billing`, `r.rateLimit`, options) are camelCase. **Dates and times are always ISO 8601 strings** (WIB) and will stay that way; the SDK never converts them to `Date`.
- **Batch:** `batch({ items, max_credits })` / `quota.estimate({ items })` are typed; items need a unique `id` and string `params`. `r.data` is `{ status: "COMPLETE" | "PARTIAL" | "FAILED", results }`.
- **Paging:** `*Iter` async generators follow `meta.next_cursor` (1,000 rows and 1 Kredit per page) and forward `signal` (every page), `ifNoneMatch` (first page) and `idempotencyKey` (as `${key}:${page}`). Exception: today's trade data (`trades`, `trades/summary`, `orderflow`, `big-trades`, `volume-profile`, `auction`, `flow-summary`, `pressure`) costs 5 Kredit per hit and uses at most 1,000 trades; older trades page backwards with `before_seq` = `meta.live_window.next_before_seq` (5 Kredit per page, not followed by the iterators; use `ptb.liveWindows(path, params, { maxPages })` to walk them with an explicit page cap). Repeat hits are charged in full. Other rates: finished-session trades/Order Flow/Big Trade 4 Kredit per page, `/market/eod` 10 per page, broker summary 3 per hit; WebSocket channels bill per second or per minute, every full minute without data while subscribed costs at least 1 Kredit per channel per symbol, and idle connections close after 15 minutes (`idle_timeout`). See https://developers.papertobillion.com/docs/pricing.
- **Credits:** `r.billing` is `{ charged, remaining, balanceAfter, free, rule, tradesBilled }` (body + `X-PTB-Credits-*` headers). `r.rateLimit` is `{ limit, remaining, reset }`.
- **ETag:** `{ ifNoneMatch: r.etag }`. A 304 sets `notModified: true` and is billed like a full response.
- **Retries:** 429, 5xx (including 503 `preparing` while data is being prepared), HTTP 202 (also used while preparing), and network errors use exponential backoff with jitter. `Retry-After` is honoured.
- **Idempotency:** automatic `Idempotency-Key` on every request, stable across retries. `{ signal }` aborts without retry; `timeoutMs` is per attempt.
- **Typed errors** for every catalog code (`InsufficientCreditsError`, `RateLimitedError`, ...).
- **WebSocket:** `Stream` supports subscribe/unsubscribe/resume, auto-reconnect, and idle ping. Only `trades` is resumed from the last `seq` per symbol (resent trades cost 5 Kredit per 1,000); other channels are simply re-subscribed. Per-channel rates are listed in `spec/asyncapi.json` (e.g. `picks` costs 1 Kredit per minute; `bookevents` 5 Kredit per second per symbol, with no initial data and no resume). Read it with `for await` or `on()`. With `maxReconnects` the iterator rejects with `StreamError` (`code: "max_reconnects"`); `connects` is a readonly counter.
- **Upgrading from 0.2.x:** see the [CHANGELOG](CHANGELOG.md).

See [`examples/`](examples).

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
