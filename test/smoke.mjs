// Runtime smoke test of the built package (dist/) on older Node versions.
// PTB_MOCK_URL=http://127.0.0.1:4010 node test/smoke.mjs
import { createRequire } from "node:module";
import { PTB, Stream, VERSION } from "../dist/index.js";

const require = createRequire(import.meta.url);
const cjs = require("../dist/index.cjs");
if (typeof cjs.PTB !== "function" || typeof Stream !== "function") throw new Error("exports missing");

const ptb = new PTB({ apiKey: "ptbk_test_dummy", baseUrl: process.env.PTB_MOCK_URL, maxRetries: 0 });
const r = await ptb.stocks.quote("BBCA");
if (r.status !== 200 || r.billing.credits_charged === undefined) throw new Error("bad response");
const b = await ptb.batch({ items: [] });
if (b.status !== 200) throw new Error("batch failed");
console.log(`smoke ok: ptb-sdk ${VERSION} on node ${process.version}`);
