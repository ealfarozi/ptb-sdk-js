**Bahasa / Language:** [Indonesia](README.md) · [English](README.en.md) · [繁體中文（香港）](README.zh-hk.md) · [简体中文](README.zh-cn.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

# PTB SDK for TypeScript / JavaScript

[![npm](https://img.shields.io/npm/v/ptb-sdk)](https://www.npmjs.com/package/ptb-sdk) [![CI](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml/badge.svg)](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**PTB Public API** 官方 TypeScript/JavaScript SDK：印尼證券交易所股票數據及分析（REST + WebSocket）。

文件：https://developers.papertobillion.com

---

### 安裝

```bash
npm install ptb-sdk
```

Node.js 18+（使用內建 `fetch`）。此套件為 ESM + CommonJS，並附帶型別。

如需 WebSocket（`Stream`），請一併安裝 `ws`（可選 peer dependency，於首次連線時載入）：

```bash
npm install ptb-sdk ws
```

### 快速開始

把 API key 存放在環境變數中。切勿把 key 寫在程式碼裏，亦不要在瀏覽器中使用，否則 key 會公開外洩。

```bash
export PTB_API_KEY=ptbk_live_...
```

```ts
import { PTB } from "ptb-sdk";

const ptb = new PTB(); // 讀取 PTB_API_KEY
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last);
console.log(q.billing.charged, q.billing.remaining); // 已用及剩餘積分（billing 區塊 + X-PTB-Credits-* header）
console.log(q.body); // 伺服器原樣傳回的 body（snake_case）
```

### 所有端點

| Path | Method |
|---|---|
| `GET /stocks/{symbol}/trades` | `ptb.stocks.trades("BBCA", { date })` |
| `GET /stocks/{symbol}/brokers/summary` | `ptb.stocks.brokersSummary("BBCA", {...})` |
| `GET /market/net-flow` | `ptb.market.netFlow({...})` |
| `GET /indices/{code}` | `ptb.indices.get("IHSG", { interval: "1d" })` |
| `GET /compare` | `ptb.compare({ symbols: ["BBCA", "BBRI"] })` |
| `POST /quota/estimate` | `ptb.quota.estimate({ items: [{ id: "a", path: "/stocks/BBCA/trades", params: { date: "2026-11-27" } }] })` |
| `POST /batch` | `ptb.batch({ items: [...], max_credits: 50 })` |

SDK 涵蓋 86 個操作。每個 method 都有自己的 `...Params` 型別及 `data` 型別，例如 `StocksSymbolTradesDataItem`。

慣例：

- **伺服器傳回的數據欄位保持 snake_case**（`r.data`、`r.meta`、`r.body`），因為這是 API 合約。SDK 自身的物件（`r.billing`、`r.rateLimit`、選項）使用 camelCase。
- **日期和時間一律是 ISO 8601 字串**（`"2026-12-01"`、`"2026-12-01T09:00:22+07:00"`，WIB），永遠不會轉換成 `Date`。這是永久決定，確保交易所時區不會偏移。
- **必填參數**依從 API：`compare` 及 `radar.technical` 必須提供 `symbols`（`compare` 2–5 個代號，`radar.technical` 最多 50 個）。列表參數（`symbols`、`fields`）接受以逗號分隔的字串或陣列。
- `batch` 及 `quota.estimate`：每個 item 必須有唯一的 `id`；`params` 的值必須是字串。`r.data.status` 為 `COMPLETE`、`PARTIAL` 或 `FAILED`；每個 `r.data.results[i]` 包含 `id`、`status`、`credits_charged`，然後是 `data`/`meta` 或 `error`。

### 會員功能

`ptb.me.*` 方法讀取及修改 API 密鑰所屬帳戶的資料（Watchlist、Alert Autopilot、通知、圖表測驗、Journal），存取規則與網頁版及 MCP 相同。Prime 已到期且沒有代幣的帳戶在續期前會收到 403；Journal 及測驗只限有效 Prime 會員及員工。每次呼叫 1 Kredit，被拒絕的請求不扣費。每則 Alert Autopilot 通知扣 2 個 Play 代幣，因此建立或恢復時必須傳 `acceptCost: true`。

```ts
await ptb.me.updateWatchlist({ action: "add", symbols: ["BBCA", "TLKM"] });
await ptb.me.alerts({ symbol: "BBCA" });
await ptb.me.createAlert({ kind: "price", symbol: "BBCA", condition: "crossing_down",
  price: 7000, expiresDays: 7, acceptCost: true });
await ptb.me.notifications({ unreadOnly: true });
await ptb.me.journal("theses");                                // 論點列表
await ptb.me.updateJournal("theses/<id>", { reason: "..." });  // 容許 "/"，拒絕 ".."
await ptb.guide.get();                                         // 功能指南，0 Kredit
```

Journal 路徑可以包含 `/`（例如 `theses/<id>`、`daily/2026-12-16`），傳送時不轉義。空段、`.`、`..`，或字母、數字、`_`、`-`、`.` 以外的字元會在發出請求前以 `TypeError` 拒絕。其他新端點：`screener.brokers`、`reference.extremeResults`。

### 分頁

```ts
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26" })) {
  // 跟隨 meta.next_cursor，每頁 1,000 行（1 積分）
}
```

Request 選項會逐頁傳遞：`signal` 傳到所有頁面，`ifNoneMatch` 只傳到第一頁（304 會結束迭代且沒有任何行），`idempotencyKey` 則變成 `${key}:${頁碼}`。

每頁 1 積分的收費適用於所有數據，但今日交易時段的成交數據除外（`trades`、`trades/summary`、`orderflow`、`big-trades`、`volume-profile`、`auction`、`flow-summary`、`pressure`）：每次 hit 收取 5 積分，每次最多使用 1,000 筆成交（預設為最新 1,000 筆，或 `from_time`/`to_time` 內的最新成交）。更早的成交以 `before_seq` = `meta.live_window.next_before_seq` 取得，每頁 5 積分。重複 hit 即使成交相同亦全額收費。此分頁不使用 `next_cursor`，iterator 不會跟隨。

其他收費：已結束交易時段的 trades、Order Flow 及 Big Trade 每頁 4 積分；`/market/eod` 每頁 10 積分；`/stocks/{symbol}/brokers/summary` 每次 3 積分。304 回應與完整回應同樣收費。WebSocket：`trades`/`orderflow`/`bigtrades`/`bookevents` 每秒 5 積分，`orderbook` 每秒 1 積分，`quote`/`index`/`picks` 每分鐘 1 積分，`heatmap`/`market` 每分鐘 5 積分；訂閱期間，每個沒有數據的完整分鐘仍按每個頻道每隻股票最少 1 積分收費；沒有訂閱的連線會在 15 分鐘後關閉（`idle_timeout`）。完整收費表及積分套餐：https://developers.papertobillion.com/docs/pricing

`ptb.liveWindows` 按每 1,000 筆成交的窗口向前回溯今日時段，並自動填入 `before_seq`。**每頁 5 積分**，因此必須設定 `{ maxPages }`（小於 1 視為 1）。當 `has_older` 為 false、`next_before_seq` 為 null、達到上限，或回應沒有 `live_window`（已結束時段：只返回一個回應）時停止。

```ts
for await (const res of ptb.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 3 })) {
  console.log(res.meta.live_window, res.data); // undefined = finished session
}
```

### 積分、ETag 及 304

```ts
const a = await ptb.market.netFlow();
const b = await ptb.market.netFlow({}, { ifNoneMatch: a.etag });
if (b.notModified) {
  // 304，data = null（照常計費）
}
```

`r.rateLimit` 包含 `limit`、`remaining` 及 `reset`。

### 重試及冪等性

狀態 429、5xx（包括數據準備中時的 503 `preparing`）、HTTP 202（伺服器準備數據時亦會使用）及網絡錯誤會自動重試（`maxRetries: 3`），採用指數退避 + jitter。`Retry-After` 會被嚴格遵從。每個 request（GET、POST、PUT、PATCH、DELETE）都自動附帶 `Idempotency-Key`，每次重試保持不變。`{ signal }` 會取消 request 且不重試；`timeoutMs` 按每次嘗試計算。可透過 `{ idempotencyKey }` 提供自訂 key。

### 錯誤

`PTBError` → `APIError`（`status`、`code`、`message`、`docsUrl`、`requestId`、`retryAfter`）→ `InvalidParamsError`、`RangeTooLargeError`、`UnauthorizedError`、`InsufficientCreditsError`、`NotFoundError`/`SymbolNotFoundError`、`RateLimitedError`、`DataPreparingError`、`ServerError`。網絡錯誤及逾時會以 `PTBConnectionError` 拋出。`ErrorCode` 型別列出擁有專屬類別的代碼。

```ts
try { await ptb.stocks.quote("XXXX"); }
catch (e) { if (e instanceof SymbolNotFoundError) console.log(e.code, e.requestId); }
```

### WebSocket

```ts
import { Stream } from "ptb-sdk";

const s = new Stream();
s.subscribe("trades", ["BBCA", "BBRI"]);
s.subscribe("trades", ["TLKM"], { backlog: 1000 }); // 初始數據：只有最近 1,000 筆成交
s.subscribe("orderflow", ["BBCA"], { tf: "1m" });
for await (const m of s) {
  if (m.type === "event") console.log(m.symbol, m.seq, m.data);
}
```

連線中斷時，SDK 會以退避方式重新連線，再對所有 channel 重新 `subscribe`。只有 `trades` channel 會由每隻股票最後的 `seq` 進行 `resume`（重發的成交每 1,000 筆收取 5 積分）；其他 channel 只會重新訂閱並從即時數據繼續。各 channel 收費列於 `spec/asyncapi.json`；例如 `picks` 每分鐘 1 積分（單一訂閱，不需 `symbols`），`bookevents` 每隻股票每秒 5 積分，沒有初始數據亦不支援 resume。連線閒置時會傳送 `ping`。除 `for await` 外，亦可使用 callback `s.on(msg => ...)`。設定 `maxReconnects` 後，超過上限時 iterator 會以 `StreamError`（`code: "max_reconnects"`）拒絕；key 被拒會得到 `StreamError` `unauthorized`。`s.connects`（唯讀）計算成功連線的次數。

### 其他

- `ptb.raw("GET", "/market/eod", { date: "2026-11-26" })` 回傳原始 `Response`（不解析、不重試）。
- `ptb.request("GET", "/path-baru")` 可呼叫 SDK 尚未收錄的端點。
- 客戶端選項：`apiKey`、`baseUrl`、`timeoutMs`、`maxRetries`、`backoffBaseMs`、`backoffMaxMs`、`fetch`、`headers`、`userAgent`。亦會讀取環境變數 `PTB_BASE_URL` 及 `PTB_STREAM_URL`。key 無法從客戶端物件讀回。
- 由 0.2.x 升級：請參閱 [CHANGELOG](CHANGELOG.md#030--unreleased)。

完整範例見 [`examples/`](examples)。

---

## 開發

```bash
npm ci
npx @stoplight/prism-cli@5.14.2 mock -p 4010 spec/openapi.json &   # mock server from the contract
PTB_MOCK_URL=http://127.0.0.1:4010 npm test
npm run lint && npm run build
npm run generate   # after spec/ changes
```

`src/version.ts` 由 `package.json` 產生（`npm run build` 及 `npm version` 會更新它；有測試檢查兩者一致）。

`src/endpoints.ts` 由 `spec/openapi.json` 產生。若未更新，CI 會失敗。

此 SDK 只是輕量客戶端，不含任何 PTB 分析邏輯。市場數據僅供參考，並非投資建議。

## 授權

MIT
