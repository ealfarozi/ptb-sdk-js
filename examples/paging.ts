// Iterate every done trade of a finished session (1 Kredit per 1,000-row page).
import { PTB } from "ptb-sdk";

const ptb = new PTB();
let total = 0;
for await (const t of ptb.stocks.tradesIter("BBCA", { date: "2026-11-26", fields: "time,price,lots,side" })) {
  total += t.lots ?? 0;
}
console.log("total lots:", total);
