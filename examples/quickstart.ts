// Quickstart: PTB_API_KEY=... npx tsx examples/quickstart.ts
import { InsufficientCreditsError, PTB } from "ptb-sdk";

const ptb = new PTB(); // reads PTB_API_KEY
const q = await ptb.stocks.quote("BBCA");
console.log("BBCA last:", q.data?.last, "charged:", q.billing.credits_charged, "remaining:", q.billing.balance_after);

try {
  const eod = await ptb.market.eod({ date: "2026-11-27", fields: "code,close,value,foreign_buy,foreign_sell" });
  console.log("rows:", eod.data?.length);
} catch (e) {
  if (e instanceof InsufficientCreditsError) console.log("top up first:", e.docsUrl);
  else throw e;
}
