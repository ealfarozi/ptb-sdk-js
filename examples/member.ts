// Member features of the account that owns the key: PTB_API_KEY=... npx tsx examples/member.ts
// 1 Kredit per hit (guide: 0). Journal and quiz need active Prime or staff; other accounts get 403.
import { APIError, PTB } from "ptb-sdk";

const ptb = new PTB(); // reads PTB_API_KEY
console.log((await ptb.guide.get()).data); // feature list, 0 Kredit
console.log("watchlist:", (await ptb.me.watchlist()).data);
console.log("alerts:", (await ptb.me.alerts({ symbol: "BBCA" })).data);
console.log("unread:", (await ptb.me.notifications({ unreadOnly: true })).data);
try {
  const theses = await ptb.me.journal("theses"); // "theses/<id>" reads one thesis; ".." is rejected
  console.log("theses:", theses.data);
} catch (e) {
  if (e instanceof APIError)
    console.log("journal:", e.code, e.docsUrl); // 403 without active Prime
  else throw e;
}
