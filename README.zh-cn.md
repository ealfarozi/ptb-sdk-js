**Bahasa / Language:** [Indonesia](README.md) · [English](README.en.md) · [繁體中文（香港）](README.zh-hk.md) · [简体中文](README.zh-cn.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

# PTB SDK for TypeScript / JavaScript

[![npm](https://img.shields.io/npm/v/ptb-sdk)](https://www.npmjs.com/package/ptb-sdk) [![CI](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml/badge.svg)](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**PTB Public API** 官方 TypeScript/JavaScript SDK：印尼证券交易所股票数据与分析（REST + WebSocket）。

文档：https://developers.papertobillion.com

---

### 安装

```bash
npm install ptb-sdk
```

Node.js 18+（使用内置 `fetch`）。该包为 ESM + CommonJS，并自带类型。

如需 WebSocket（`Stream`），还要安装 `ws`（可选 peer dependency，在首次连接时加载）：

```bash
npm install ptb-sdk ws
```

### 快速开始

把 API key 保存在环境变量中。切勿把 key 写进代码，也不要在浏览器中使用，否则 key 会公开泄露。

```bash
export PTB_API_KEY=ptbk_live_...
```

```ts
import { PTB } from "ptb-sdk";

const ptb = new PTB(); // 读取 PTB_API_KEY
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last);
console.log(q.billing.charged, q.billing.remaining); // 已用与剩余积分（billing 区块 + X-PTB-Credits-* header）
console.log(q.body); // 服务器原样返回的 body（snake_case）
```

### 所有端点

| Path | Method |
|---|---|
| `GET /stocks/{symbol}/trades` | `ptb.stocks.trades("BBCA", { date })` |
| `GET /stocks/{symbol}/brokers/summary` | `ptb.stocks.brokersSummary("BBCA", {...})` |
| `GET /market/net-flow` | `ptb.market.netFlow({...})` |
| `GET /indices/{code}` | `ptb.indices.get("IHSG", { interval: "1d" })` |
| `GET /compare` | `ptb.compare({ symbols: ["BBCA", "BBRI"] })` |
| `POST /quota/estimate` | `ptb.quota.estimate({ items: [{ id: "a", path: "/stocks/BBCA/trades", params: { date: "2026-11-27" } }] })` |
| `POST /batch` | `ptb.batch({ items: [...], max_credits: 50 })` |

SDK 覆盖 86 个操作。每个 method 都有自己的 `...Params` 类型和 `data` 类型，例如 `StocksSymbolTradesDataItem`。

约定：

- **服务器返回的数据字段保持 snake_case**（`r.data`、`r.meta`、`r.body`），因为这是 API 契约。SDK 自身的对象（`r.billing`、`r.rateLimit`、选项）使用 camelCase。
- **日期和时间始终是 ISO 8601 字符串**（`"2026-12-01"`、`"2026-12-01T09:00:22+07:00"`，WIB），永远不会转换为 `Date`。这是永久决定，确保交易所时区不会偏移。
- **必填参数**遵循 API：`compare` 和 `radar.technical` 必须提供 `symbols`（`compare` 2–5 个代码，`radar.technical` 最多 50 个）。列表参数（`symbols`、`fields`）接受逗号分隔的字符串或数组。
- `batch` 和 `quota.estimate`：每个 item 必须有唯一的 `id`；`params` 的值必须是字符串。`r.data.status` 为 `COMPLETE`、`PARTIAL` 或 `FAILED`；每个 `r.data.results[i]` 包含 `id`、`status`、`credits_charged`，然后是 `data`/`meta` 或 `error`。

### 会员功能

`ptb.me.*` 方法读取和修改 API 密钥所属账户的数据（Watchlist、Alert Autopilot、通知、图表测验、Journal），访问规则与网页版和 MCP 相同。Prime 已到期且没有代币的账户在续费前返回 403；Journal 和测验仅限有效 Prime 会员和员工。每次调用 1 Kredit，被拒绝的请求不扣费。每条 Alert Autopilot 通知扣 2 个 Play 代币，因此创建或恢复时必须传 `acceptCost: true`。

```ts
await ptb.me.updateWatchlist({ action: "add", symbols: ["BBCA", "TLKM"] });
await ptb.me.alerts({ symbol: "BBCA" });
await ptb.me.createAlert({ kind: "price", symbol: "BBCA", condition: "crossing_down",
  price: 7000, expiresDays: 7, acceptCost: true });
await ptb.me.notifications({ unreadOnly: true });
await ptb.me.journal("theses");                                // 论点列表
await ptb.me.updateJournal("theses/<id>", { reason: "..." });  // 允许 "/"，拒绝 ".."
await ptb.guide.get();                                         // 功能指南，0 Kredit
```

Journal 路径可以包含 `/`（例如 `theses/<id>`、`daily/2026-12-16`），发送时不转义。空段、`.`、`..`，或字母、数字、`_`、`-`、`.` 以外的字符会在发出请求前以 `TypeError` 拒绝。其他新端点：`screener.brokers`、`reference.extremeResults`。

### 分页

```ts
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26" })) {
  // 跟随 meta.next_cursor，每页 1,000 行（1 积分）
}
```

Request 选项逐页传递：`signal` 传给所有页面，`ifNoneMatch` 只传给第一页（304 会结束迭代且没有任何行），`idempotencyKey` 变为 `${key}:${页码}`。

每页 1 积分的收费适用于所有数据，但今日交易时段的成交数据除外（`trades`、`trades/summary`、`orderflow`、`big-trades`、`volume-profile`、`auction`、`flow-summary`、`pressure`）：每次 hit 收取 5 积分，每次最多使用 1,000 笔成交（默认为最新 1,000 笔，或 `from_time`/`to_time` 内的最新成交）。更早的成交用 `before_seq` = `meta.live_window.next_before_seq` 获取，每页 5 积分。重复 hit 即使成交相同也全额收费。这种分页不使用 `next_cursor`，iterator 不会跟随。

其他费率：已结束交易时段的 trades、Order Flow 与 Big Trade 每页 4 积分；`/market/eod` 每页 10 积分；`/stocks/{symbol}/brokers/summary` 每次 3 积分。304 响应与完整响应同样计费。WebSocket：`trades`/`orderflow`/`bigtrades`/`bookevents` 每秒 5 积分，`orderbook` 每秒 1 积分，`quote`/`index`/`picks` 每分钟 1 积分，`heatmap`/`market` 每分钟 5 积分；订阅期间，每个没有数据的完整分钟仍按每个频道每只股票至少 1 积分计费；没有订阅的连接会在 15 分钟后关闭（`idle_timeout`）。完整费率与积分套餐：https://developers.papertobillion.com/docs/pricing

`ptb.liveWindows` 按每 1,000 笔成交的窗口向前回溯今日时段，并自动填入 `before_seq`。**每页 5 积分**，因此必须设置 `{ maxPages }`（小于 1 视为 1）。当 `has_older` 为 false、`next_before_seq` 为 null、达到上限，或响应没有 `live_window`（已结束时段：只返回一个响应）时停止。

```ts
for await (const res of ptb.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 3 })) {
  console.log(res.meta.live_window, res.data); // undefined = finished session
}
```

### 积分、ETag 与 304

```ts
const a = await ptb.market.netFlow();
const b = await ptb.market.netFlow({}, { ifNoneMatch: a.etag });
if (b.notModified) {
  // 304，data = null（照常计费）
}
```

`r.rateLimit` 包含 `limit`、`remaining` 和 `reset`。

### 重试与幂等性

状态 429、5xx（包括数据准备中时的 503 `preparing`）、HTTP 202（服务器准备数据时也会使用）以及网络错误会自动重试（`maxRetries: 3`），采用指数退避 + jitter。`Retry-After` 会被严格遵循。每个 request（GET、POST、PUT、PATCH、DELETE）都自动携带 `Idempotency-Key`，每次重试保持不变。`{ signal }` 会取消 request 且不重试；`timeoutMs` 按每次尝试计算。可以通过 `{ idempotencyKey }` 提供自定义 key。

### 错误

`PTBError` → `APIError`（`status`、`code`、`message`、`docsUrl`、`requestId`、`retryAfter`）→ `InvalidParamsError`、`RangeTooLargeError`、`UnauthorizedError`、`InsufficientCreditsError`、`NotFoundError`/`SymbolNotFoundError`、`RateLimitedError`、`DataPreparingError`、`ServerError`。网络错误和超时以 `PTBConnectionError` 抛出。`ErrorCode` 类型列出拥有专属类的代码。

```ts
try { await ptb.stocks.quote("XXXX"); }
catch (e) { if (e instanceof SymbolNotFoundError) console.log(e.code, e.requestId); }
```

### WebSocket

```ts
import { Stream } from "ptb-sdk";

const s = new Stream();
s.subscribe("trades", ["BBCA", "BBRI"]);
s.subscribe("trades", ["TLKM"], { backlog: 1000 }); // 初始数据：仅最近 1,000 笔成交
s.subscribe("orderflow", ["BBCA"], { tf: "1m" });
for await (const m of s) {
  if (m.type === "event") console.log(m.symbol, m.seq, m.data);
}
```

连接断开时，SDK 会以退避方式重新连接，然后对所有 channel 重新 `subscribe`。只有 `trades` channel 会从每只股票最后的 `seq` 进行 `resume`（重发的成交每 1,000 笔收取 5 积分）；其他 channel 只会重新订阅并从实时数据继续。各 channel 的收费列在 `spec/asyncapi.json` 中；例如 `picks` 每分钟 1 积分（单个订阅，不需要 `symbols`），`bookevents` 每只股票每秒 5 积分，没有初始数据，也不支持 resume。连接空闲时会发送 `ping`。除了 `for await`，也可以使用回调 `s.on(msg => ...)`。设置 `maxReconnects` 后，超过上限时 iterator 会以 `StreamError`（`code: "max_reconnects"`）拒绝；key 被拒绝会得到 `StreamError` `unauthorized`。`s.connects`（只读）统计成功连接的次数。

### 其他

- `ptb.raw("GET", "/market/eod", { date: "2026-11-26" })` 返回原始 `Response`（不解析、不重试）。
- `ptb.request("GET", "/path-baru")` 调用 SDK 尚未收录的端点。
- 客户端选项：`apiKey`、`baseUrl`、`timeoutMs`、`maxRetries`、`backoffBaseMs`、`backoffMaxMs`、`fetch`、`headers`、`userAgent`。也会读取环境变量 `PTB_BASE_URL` 和 `PTB_STREAM_URL`。key 无法从客户端对象读回。
- 从 0.2.x 升级：请参阅 [CHANGELOG](CHANGELOG.md#030--unreleased)。

完整示例见 [`examples/`](examples)。

---

## 开发

```bash
npm ci
npx @stoplight/prism-cli@5.14.2 mock -p 4010 spec/openapi.json &   # mock server from the contract
PTB_MOCK_URL=http://127.0.0.1:4010 npm test
npm run lint && npm run build
npm run generate   # after spec/ changes
```

`src/version.ts` 由 `package.json` 生成（`npm run build` 和 `npm version` 会刷新它；有测试检查两者一致）。

`src/endpoints.ts` 由 `spec/openapi.json` 生成。若未更新，CI 会失败。

此 SDK 只是轻量客户端，不包含任何 PTB 分析逻辑。市场数据仅供参考，并非投资建议。

## 许可证

MIT
