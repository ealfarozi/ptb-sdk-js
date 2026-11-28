// Live trades; reconnects and resumes from the last seq automatically.
import { Stream } from "ptb-sdk";

const s = new Stream(); // reads PTB_API_KEY
s.subscribe("trades", ["BBCA", "BBRI"]);
for await (const m of s) {
  if (m.type === "event") console.log(m.symbol, m.seq, m.data);
  else if (m.type === "error") console.error("error:", m);
}
