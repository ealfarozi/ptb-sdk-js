**Bahasa / Language:** [Indonesia](README.md) · [English](README.en.md) · [繁體中文（香港）](README.zh-hk.md) · [简体中文](README.zh-cn.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

# PTB SDK for TypeScript / JavaScript

[![npm](https://img.shields.io/npm/v/ptb-sdk)](https://www.npmjs.com/package/ptb-sdk) [![CI](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml/badge.svg)](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**PTB Public API** 公式 TypeScript/JavaScript SDK：インドネシア証券取引所の株式データと分析（REST + WebSocket）。

ドキュメント：https://developers.papertobillion.com

---

### インストール

```bash
npm install ptb-sdk
```

Node.js 18+（組み込みの `fetch` を使用）。パッケージは ESM + CommonJS で、型を同梱しています。

WebSocket（`Stream`）を使う場合は `ws` もインストールしてください（任意の peer dependency、最初の接続時に読み込まれます）：

```bash
npm install ptb-sdk ws
```

### クイックスタート

API key は環境変数に保存してください。key をコードに書かず、ブラウザでも使わないでください。key が一般に公開されてしまいます。

```bash
export PTB_API_KEY=ptbk_live_...
```

```ts
import { PTB } from "ptb-sdk";

const ptb = new PTB(); // PTB_API_KEY を読み込む
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last);
console.log(q.billing.charged, q.billing.remaining); // 消費クレジットと残高（billing ブロック + X-PTB-Credits-* ヘッダー）
console.log(q.body); // サーバーから届いたままの生の body（snake_case）
```

### 全エンドポイント

| Path | Method |
|---|---|
| `GET /stocks/{symbol}/trades` | `ptb.stocks.trades("BBCA", { date })` |
| `GET /stocks/{symbol}/brokers/summary` | `ptb.stocks.brokersSummary("BBCA", {...})` |
| `GET /market/net-flow` | `ptb.market.netFlow({...})` |
| `GET /indices/{code}` | `ptb.indices.get("IHSG", { interval: "1d" })` |
| `GET /compare` | `ptb.compare({ symbols: ["BBCA", "BBRI"] })` |
| `POST /quota/estimate` | `ptb.quota.estimate({ items: [{ id: "a", path: "/stocks/BBCA/trades", params: { date: "2026-11-27" } }] })` |
| `POST /batch` | `ptb.batch({ items: [...], max_credits: 50 })` |

SDK は 86 個の operation をカバーします。各 method には専用の `...Params` 型と `data` 型があります（例：`StocksSymbolTradesDataItem`）。

規約：

- **サーバーのデータフィールドは snake_case のまま**です（`r.data`、`r.meta`、`r.body`）。これが API の契約だからです。SDK 独自のオブジェクト（`r.billing`、`r.rateLimit`、オプション）は camelCase を使います。
- **日付と時刻は常に ISO 8601 文字列**です（`"2026-12-01"`、`"2026-12-01T09:00:22+07:00"`、WIB）。`Date` に変換されることはありません。取引所のタイムゾーンがずれないようにするための恒久的な決定です。
- **必須パラメータ**は API に従います：`compare` と `radar.technical` では `symbols` が必須です（`compare` は 2–5 銘柄、`radar.technical` は最大 50）。リスト型パラメータ（`symbols`、`fields`）はカンマ区切りの文字列または配列を受け付けます。
- `batch` と `quota.estimate`：各 item には一意の `id` が必要で、`params` の値は文字列でなければなりません。`r.data.status` は `COMPLETE`、`PARTIAL`、`FAILED` のいずれかで、各 `r.data.results[i]` には `id`、`status`、`credits_charged`、続いて `data`/`meta` または `error` が入ります。

### メンバー機能

`ptb.me.*` メソッドは API キー所有者のアカウントのデータ（Watchlist、Alert Autopilot、通知、チャートクイズ、Journal）を読み書きします。アクセスルールは Web と MCP と同じです。Prime が終了しトークンのないアカウントは更新まで 403 になります。Journal とクイズは有効な Prime とスタッフのみ。1 ヒット 1 Kredit、拒否されたリクエストは課金されません。Alert Autopilot の通知は 1 件ごとに Play トークン 2 枚を消費するため、作成・再開時は `acceptCost: true` が必須です。

```ts
await ptb.me.updateWatchlist({ action: "add", symbols: ["BBCA", "TLKM"] });
await ptb.me.alerts({ symbol: "BBCA" });
await ptb.me.createAlert({ kind: "price", symbol: "BBCA", condition: "crossing_down",
  price: 7000, expiresDays: 7, acceptCost: true });
await ptb.me.notifications({ unreadOnly: true });
await ptb.me.journal("theses");                                // テーシス一覧
await ptb.me.updateJournal("theses/<id>", { reason: "..." });  // "/" 可、".." は拒否
await ptb.guide.get();                                         // 機能ガイド、0 Kredit
```

Journal のパスには `/` を含められ（例: `theses/<id>`、`daily/2026-12-16`）、エスケープせずに送信されます。空、`.`、`..` のセグメントや、英数字・`_`・`-`・`.` 以外の文字はリクエスト前に `TypeError` で拒否されます。その他の新エンドポイント: `screener.brokers`、`reference.extremeResults`。

### ページング

```ts
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26" })) {
  // meta.next_cursor をたどる、1 ページ 1,000 行（1 クレジット）
}
```

Request オプションはページごとに引き継がれます：`signal` はすべてのページへ、`ifNoneMatch` は最初のページのみ（304 なら行なしで反復が終了）、`idempotencyKey` は `${key}:${ページ}` になります。

1 ページあたり 1 クレジットの料金が適用されますが、本日のセッションの約定データ（`trades`、`trades/summary`、`orderflow`、`big-trades`、`volume-profile`、`auction`、`flow-summary`、`pressure`）は例外です：1 hit あたり 5 クレジットで、1 hit が使う約定は最大 1,000 件です（既定は直近 1,000 件、または `from_time`/`to_time` 内の直近分）。それより古い約定は `before_seq` = `meta.live_window.next_before_seq` で取得し、1 ページあたり 5 クレジットです。同じ約定でも再度の hit は全額課金されます。このページングは `next_cursor` を使わないため、iterator は追跡しません。

その他の料金：終了したセッションの trades・Order Flow・Big Trade は 1 ページ 4 クレジット、`/market/eod` は 1 ページ 10 クレジット、`/stocks/{symbol}/brokers/summary` は 1 回 3 クレジットです。304 レスポンスも通常のレスポンスと同じく課金されます。WebSocket：`trades`/`orderflow`/`bigtrades`/`bookevents` は毎秒 5 クレジット、`orderbook` は毎秒 1 クレジット、`quote`/`index`/`picks` は毎分 1 クレジット、`heatmap`/`market` は毎分 5 クレジットです。購読中はデータのない 1 分ごとにも、チャネル・銘柄ごとに最低 1 クレジットが課金されます。購読のない接続は 15 分後に切断されます（`idle_timeout`）。料金一覧とクレジットプラン：https://developers.papertobillion.com/docs/pricing

`ptb.liveWindows` は本日のセッションを 1,000 件ずつ過去へさかのぼり、`before_seq` を自動で設定します。**1 ページ 5 クレジット**のため `{ maxPages }` は必須です（1 未満は 1）。`has_older` が false、`next_before_seq` が null、上限到達、または `live_window` のない応答（終了済みセッション：1 応答のみ）で停止します。

```ts
for await (const res of ptb.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 3 })) {
  console.log(res.meta.live_window, res.data); // undefined = finished session
}
```

### クレジット、ETag、304

```ts
const a = await ptb.market.netFlow();
const b = await ptb.market.netFlow({}, { ifNoneMatch: a.etag });
if (b.notModified) {
  // 304、data = null（通常どおり課金）
}
```

`r.rateLimit` には `limit`、`remaining`、`reset` が入ります。

### リトライと冪等性

ステータス 429、5xx（データ準備中の 503 `preparing` を含む）、HTTP 202（サーバーがデータ準備中にも使用）、ネットワークエラーは、指数バックオフ + jitter で自動的にリトライされます（`maxRetries: 3`）。`Retry-After` には正確に従います。すべての request（GET、POST、PUT、PATCH、DELETE）に、リトライ間で同一の `Idempotency-Key` が自動で付与されます。`{ signal }` はリトライなしで request を中止し、`timeoutMs` は試行ごとに適用されます。独自の key は `{ idempotencyKey }` で渡せます。

### エラー

`PTBError` → `APIError`（`status`、`code`、`message`、`docsUrl`、`requestId`、`retryAfter`）→ `InvalidParamsError`、`RangeTooLargeError`、`UnauthorizedError`、`InsufficientCreditsError`、`NotFoundError`/`SymbolNotFoundError`、`RateLimitedError`、`DataPreparingError`、`ServerError`。ネットワークエラーとタイムアウトは `PTBConnectionError` として投げられます。`ErrorCode` 型には専用クラスを持つコードが含まれます。

```ts
try { await ptb.stocks.quote("XXXX"); }
catch (e) { if (e instanceof SymbolNotFoundError) console.log(e.code, e.requestId); }
```

### WebSocket

```ts
import { Stream } from "ptb-sdk";

const s = new Stream();
s.subscribe("trades", ["BBCA", "BBRI"]);
s.subscribe("trades", ["TLKM"], { backlog: 1000 }); // 初期データ：直近 1,000 件の約定のみ
s.subscribe("orderflow", ["BBCA"], { tf: "1m" });
for await (const m of s) {
  if (m.type === "event") console.log(m.symbol, m.seq, m.data);
}
```

接続が切れると、SDK はバックオフしながら再接続し、すべての channel に再度 `subscribe` します。銘柄ごとの最後の `seq` から `resume` されるのは `trades` channel のみです（再送された約定は 1,000 件あたり 5 クレジット）。他の channel は単に再購読され、リアルタイムデータから続きます。channel ごとの料金は `spec/asyncapi.json` に記載されています。例えば `picks` は 1 分あたり 1 クレジット（購読は 1 つ、`symbols` なし）、`bookevents` は銘柄ごとに 1 秒あたり 5 クレジットで、初期データも resume もありません。接続がアイドル状態のときは `ping` を送ります。`for await` のほか、コールバック `s.on(msg => ...)` も使えます。`maxReconnects` を指定すると、上限を超えた後に iterator が `StreamError`（`code: "max_reconnects"`）で reject されます。key が拒否されると `StreamError` `unauthorized` になります。`s.connects`（読み取り専用）は成功した接続数を数えます。

### その他

- `ptb.raw("GET", "/market/eod", { date: "2026-11-26" })` は生の `Response` を返します（パースもリトライもなし）。
- `ptb.request("GET", "/path-baru")` は SDK にまだないエンドポイントを呼び出します。
- クライアントオプション：`apiKey`、`baseUrl`、`timeoutMs`、`maxRetries`、`backoffBaseMs`、`backoffMaxMs`、`fetch`、`headers`、`userAgent`。環境変数 `PTB_BASE_URL` と `PTB_STREAM_URL` も読み込みます。key をクライアントオブジェクトから読み戻すことはできません。
- 0.2.x からのアップグレード：[CHANGELOG](CHANGELOG.md#030--unreleased) を参照してください。

完全な例は [`examples/`](examples) にあります。

---

## 開発

```bash
npm ci
npx @stoplight/prism-cli@5.14.2 mock -p 4010 spec/openapi.json &   # mock server from the contract
PTB_MOCK_URL=http://127.0.0.1:4010 npm test
npm run lint && npm run build
npm run generate   # after spec/ changes
```

`src/version.ts` は `package.json` から生成されます（`npm run build` と `npm version` が更新し、両者の一致はテストで確認されます）。

`src/endpoints.ts` は `spec/openapi.json` から生成されます。最新でない場合、CI は失敗します。

この SDK は薄いクライアントにすぎず、PTB の分析ロジックは含みません。市場データは情報であり、投資助言ではありません。

## ライセンス

MIT
