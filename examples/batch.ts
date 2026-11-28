// Several requests in one call. Idempotency-Key is added automatically (safe to retry).
import { PTB } from "ptb-sdk";

const ptb = new PTB();
const r = await ptb.batch({
  items: [
    { id: "a", path: "/stocks/BBCA/brokers/summary", params: { date: "2026-11-26" } },
    { id: "b", path: "/stocks/BBRI/ohlcv", params: { from: "2026-11-01", to: "2026-11-26" } },
  ],
  max_credits: 50,
});
console.log(r.data?.status, r.billing.credits_charged);
