**Bahasa / Language:** [Indonesia](README.md) · [English](README.en.md) · [繁體中文（香港）](README.zh-hk.md) · [简体中文](README.zh-cn.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

# PTB SDK for TypeScript / JavaScript

[![npm](https://img.shields.io/npm/v/ptb-sdk)](https://www.npmjs.com/package/ptb-sdk) [![CI](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml/badge.svg)](https://github.com/ealfarozi/ptb-sdk-js/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**PTB Public API** 공식 TypeScript/JavaScript SDK: 인도네시아 증권거래소 주식 데이터 및 분석 (REST + WebSocket).

문서: https://developers.papertobillion.com

---

### 설치

```bash
npm install ptb-sdk
```

Node.js 18+ (내장 `fetch` 사용). 이 패키지는 ESM + CommonJS이며 타입을 포함합니다.

WebSocket(`Stream`)을 쓰려면 `ws`도 설치하세요(선택적 peer dependency, 첫 연결 시 로드됨):

```bash
npm install ptb-sdk ws
```

### 빠른 시작

API key는 환경 변수에 저장하세요. key를 코드에 쓰지 말고, 브라우저에서도 사용하지 마세요. key가 공개적으로 노출됩니다.

```bash
export PTB_API_KEY=ptbk_live_...
```

```ts
import { PTB } from "ptb-sdk";

const ptb = new PTB(); // PTB_API_KEY를 읽음
const q = await ptb.stocks.quote("BBCA");
console.log(q.data?.last);
console.log(q.billing.charged, q.billing.remaining); // 사용한 크레딧과 잔여 크레딧 (billing 블록 + X-PTB-Credits-* 헤더)
console.log(q.body); // 서버가 보낸 그대로의 원시 body (snake_case)
```

### 전체 엔드포인트

| Path | Method |
|---|---|
| `GET /stocks/{symbol}/trades` | `ptb.stocks.trades("BBCA", { date })` |
| `GET /stocks/{symbol}/brokers/summary` | `ptb.stocks.brokersSummary("BBCA", {...})` |
| `GET /market/net-flow` | `ptb.market.netFlow({...})` |
| `GET /indices/{code}` | `ptb.indices.get("IHSG", { interval: "1d" })` |
| `GET /compare` | `ptb.compare({ symbols: ["BBCA", "BBRI"] })` |
| `POST /quota/estimate` | `ptb.quota.estimate({ items: [{ id: "a", path: "/stocks/BBCA/trades", params: { date: "2026-11-27" } }] })` |
| `POST /batch` | `ptb.batch({ items: [...], max_credits: 50 })` |

SDK는 86개 operation을 다룹니다. 모든 method에는 고유한 `...Params` 타입과 `data` 타입이 있습니다(예: `StocksSymbolTradesDataItem`).

규칙:

- **서버의 데이터 필드는 snake_case를 유지합니다**(`r.data`, `r.meta`, `r.body`). 이것이 API 계약이기 때문입니다. SDK가 만든 객체(`r.billing`, `r.rateLimit`, 옵션)는 camelCase를 씁니다.
- **날짜와 시간은 항상 ISO 8601 문자열입니다**(`"2026-12-01"`, `"2026-12-01T09:00:22+07:00"`, WIB). `Date`로 변환되지 않으며, 거래소 시간대가 어긋나지 않도록 한 영구적인 결정입니다.
- **필수 파라미터**는 API를 따릅니다: `compare`와 `radar.technical`은 `symbols`가 필수입니다(`compare`는 2–5개 코드, `radar.technical`은 최대 50개). 목록 파라미터(`symbols`, `fields`)는 쉼표로 구분된 문자열 또는 배열을 받습니다.
- `batch`와 `quota.estimate`: 모든 item에 고유한 `id`가 필요하며, `params` 값은 문자열이어야 합니다. `r.data.status`는 `COMPLETE`, `PARTIAL`, `FAILED` 중 하나이고, 각 `r.data.results[i]`에는 `id`, `status`, `credits_charged`, 그리고 `data`/`meta` 또는 `error`가 들어 있습니다.

### 회원 기능

`ptb.me.*` 메서드는 API 키 소유 계정의 데이터(Watchlist, Alert Autopilot, 알림, 차트 퀴즈, Journal)를 읽고 변경합니다. 접근 규칙은 웹 및 MCP와 같습니다. Prime이 끝났고 토큰이 없는 계정은 갱신할 때까지 403을 받습니다. Journal과 퀴즈는 활성 Prime과 스태프 전용입니다. 히트당 1 Kredit이며 거부된 요청은 차감되지 않습니다. Alert Autopilot 알림은 건당 Play 토큰 2개가 차감되므로 생성·재개 시 `acceptCost: true`가 필요합니다.

```ts
await ptb.me.updateWatchlist({ action: "add", symbols: ["BBCA", "TLKM"] });
await ptb.me.alerts({ symbol: "BBCA" });
await ptb.me.createAlert({ kind: "price", symbol: "BBCA", condition: "crossing_down",
  price: 7000, expiresDays: 7, acceptCost: true });
await ptb.me.notifications({ unreadOnly: true });
await ptb.me.journal("theses");                                // 테시스 목록
await ptb.me.updateJournal("theses/<id>", { reason: "..." });  // "/" 허용, ".." 거부
await ptb.guide.get();                                         // 기능 가이드, 0 Kredit
```

Journal 경로에는 `/`를 넣을 수 있으며(예: `theses/<id>`, `daily/2026-12-16`) 이스케이프 없이 전송됩니다. 빈 세그먼트, `.`, `..`, 또는 영문자·숫자·`_`·`-`·`.` 이외의 문자는 요청 전에 `TypeError`로 거부됩니다. 그 밖의 새 엔드포인트: `screener.brokers`, `reference.extremeResults`.

### 페이징

```ts
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26" })) {
  // meta.next_cursor를 따라감, 페이지당 1,000행 (1 크레딧)
}
```

Request 옵션은 페이지마다 전달됩니다: `signal`은 모든 페이지에, `ifNoneMatch`는 첫 페이지에만(304이면 행 없이 반복이 끝남), `idempotencyKey`는 `${key}:${페이지}`가 됩니다.

페이지당 1 크레딧 요금이 적용되며, 오늘 세션의 체결 데이터(`trades`, `trades/summary`, `orderflow`, `big-trades`, `volume-profile`, `auction`, `flow-summary`, `pressure`)는 예외입니다: hit당 5 크레딧이며, 한 hit는 최대 1,000건의 체결을 사용합니다(기본값은 최근 1,000건, 또는 `from_time`/`to_time` 안의 최근 체결). 더 오래된 체결은 `before_seq` = `meta.live_window.next_before_seq`로 가져오며 페이지당 5 크레딧입니다. 같은 체결이라도 다시 hit하면 전액 청구됩니다. 이 페이지는 `next_cursor`를 쓰지 않으므로 iterator가 따라가지 않습니다.

기타 요금: 종료된 세션의 trades, Order Flow, Big Trade는 페이지당 4 크레딧, `/market/eod`는 페이지당 10 크레딧, `/stocks/{symbol}/brokers/summary`는 호출당 3 크레딧입니다. 304 응답도 일반 응답과 동일하게 과금됩니다. WebSocket: `trades`/`orderflow`/`bigtrades`/`bookevents`는 초당 5 크레딧, `orderbook`은 초당 1 크레딧, `quote`/`index`/`picks`는 분당 1 크레딧, `heatmap`/`market`은 분당 5 크레딧입니다. 구독 중에는 데이터가 없는 1분마다 채널·종목별로 최소 1 크레딧이 과금되며, 구독이 없는 연결은 15분 후 종료됩니다(`idle_timeout`). 전체 요금표와 크레딧 플랜: https://developers.papertobillion.com/docs/pricing

`ptb.liveWindows`는 오늘 세션을 1,000건 단위로 과거 방향으로 순회하며 `before_seq`를 자동으로 채웁니다. **페이지당 5 크레딧**이므로 `{ maxPages }`는 필수입니다(1 미만은 1). `has_older`가 false, `next_before_seq`가 null, 상한 도달, 또는 `live_window`가 없는 응답(종료된 세션: 응답 1개)에서 멈춥니다.

```ts
for await (const res of ptb.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 3 })) {
  console.log(res.meta.live_window, res.data); // undefined = finished session
}
```

### 크레딧, ETag, 304

```ts
const a = await ptb.market.netFlow();
const b = await ptb.market.netFlow({}, { ifNoneMatch: a.etag });
if (b.notModified) {
  // 304, data = null (일반 응답과 동일하게 과금)
}
```

`r.rateLimit`에는 `limit`, `remaining`, `reset`이 있습니다.

### 재시도와 멱등성

상태 429, 5xx(데이터 준비 중의 503 `preparing` 포함), HTTP 202(서버가 데이터를 준비할 때도 사용), 네트워크 오류는 지수 백오프 + jitter로 자동 재시도됩니다(`maxRetries: 3`). `Retry-After`는 정확히 따릅니다. 모든 request(GET, POST, PUT, PATCH, DELETE)에는 재시도마다 동일한 `Idempotency-Key`가 자동으로 붙습니다. `{ signal }`은 재시도 없이 request를 취소하고, `timeoutMs`는 시도마다 적용됩니다. `{ idempotencyKey }`로 직접 key를 줄 수 있습니다.

### 오류

`PTBError` → `APIError` (`status`, `code`, `message`, `docsUrl`, `requestId`, `retryAfter`) → `InvalidParamsError`, `RangeTooLargeError`, `UnauthorizedError`, `InsufficientCreditsError`, `NotFoundError`/`SymbolNotFoundError`, `RateLimitedError`, `DataPreparingError`, `ServerError`. 네트워크 오류와 타임아웃은 `PTBConnectionError`로 던져집니다. `ErrorCode` 타입에는 전용 클래스가 있는 코드가 들어 있습니다.

```ts
try { await ptb.stocks.quote("XXXX"); }
catch (e) { if (e instanceof SymbolNotFoundError) console.log(e.code, e.requestId); }
```

### WebSocket

```ts
import { Stream } from "ptb-sdk";

const s = new Stream();
s.subscribe("trades", ["BBCA", "BBRI"]);
s.subscribe("trades", ["TLKM"], { backlog: 1000 }); // 초기 데이터: 최근 1,000건 체결만
s.subscribe("orderflow", ["BBCA"], { tf: "1m" });
for await (const m of s) {
  if (m.type === "event") console.log(m.symbol, m.seq, m.data);
}
```

연결이 끊기면 SDK는 백오프로 다시 연결한 뒤 모든 channel에 다시 `subscribe`합니다. `trades` channel만 종목별 마지막 `seq`부터 `resume`됩니다(재전송된 체결은 1,000건당 5 크레딧). 다른 channel은 단순히 다시 구독되어 실시간 데이터부터 이어집니다. channel별 요금은 `spec/asyncapi.json`에 있습니다. 예를 들어 `picks`는 분당 1 크레딧(구독 하나, `symbols` 없음), `bookevents`는 종목당 초당 5 크레딧이며 초기 데이터와 resume이 없습니다. 연결이 유휴 상태이면 `ping`을 보냅니다. `for await` 외에 콜백 `s.on(msg => ...)`도 쓸 수 있습니다. `maxReconnects`를 지정하면 그 한도를 넘은 뒤 iterator가 `StreamError`(`code: "max_reconnects"`)로 거부되며, key가 거부되면 `StreamError` `unauthorized`가 발생합니다. `s.connects`(읽기 전용)는 성공한 연결 수를 셉니다.

### 기타

- `ptb.raw("GET", "/market/eod", { date: "2026-11-26" })`는 원시 `Response`를 반환합니다(파싱과 재시도 없음).
- `ptb.request("GET", "/path-baru")`는 SDK에 아직 없는 엔드포인트를 호출합니다.
- 클라이언트 옵션: `apiKey`, `baseUrl`, `timeoutMs`, `maxRetries`, `backoffBaseMs`, `backoffMaxMs`, `fetch`, `headers`, `userAgent`. 환경 변수 `PTB_BASE_URL`과 `PTB_STREAM_URL`도 읽습니다. key는 클라이언트 객체에서 다시 읽을 수 없습니다.
- 0.2.x에서 업그레이드: [CHANGELOG](CHANGELOG.md#030--unreleased)를 참고하세요.

전체 예제는 [`examples/`](examples)에 있습니다.

---

## 개발

```bash
npm ci
npx @stoplight/prism-cli@5.14.2 mock -p 4010 spec/openapi.json &   # mock server from the contract
PTB_MOCK_URL=http://127.0.0.1:4010 npm test
npm run lint && npm run build
npm run generate   # after spec/ changes
```

`src/version.ts`는 `package.json`에서 생성됩니다(`npm run build`와 `npm version`이 갱신하며, 둘이 일치하는지 테스트가 확인합니다).

`src/endpoints.ts`는 `spec/openapi.json`에서 생성됩니다. 최신 상태가 아니면 CI가 실패합니다.

이 SDK는 얇은 클라이언트일 뿐이며 PTB 분석 로직을 포함하지 않습니다. 시장 데이터는 정보이며 투자 조언이 아닙니다.

## 라이선스

MIT
