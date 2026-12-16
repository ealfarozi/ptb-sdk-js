/**
 * Calls every endpoint against a mock generated from spec/openapi.json (Prism).
 *   npx @stoplight/prism-cli mock -p 4010 spec/openapi.json
 *   PTB_MOCK_URL=http://127.0.0.1:4010 npm test
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OPERATIONS } from "../src/endpoints.js";
import { PTB, RateLimitedError } from "../src/index.js";

const MOCK = process.env.PTB_MOCK_URL;
const spec = JSON.parse(readFileSync(new URL("../spec/openapi.json", import.meta.url), "utf8"));
const cases: [string, string, any][] = [];
for (const [path, item] of Object.entries<any>(spec.paths))
  for (const [m, op] of Object.entries<any>(item)) cases.push([m.toUpperCase(), path, op]);

describe.skipIf(!MOCK)("contract vs Prism mock", () => {
  const c = new PTB({ apiKey: "ptbk_test_dummy", baseUrl: MOCK, maxRetries: 0 });

  it.each(cases)("%s %s", async (method, path, op) => {
    let target: any = c;
    let fn: any;
    for (const part of OPERATIONS[`${method} ${path}`].split(".")) {
      fn = target[part];
      if (typeof fn !== "function") target = fn;
    }
    const args: unknown[] = op.parameters
      .filter((p: any) => p.in === "path")
      // The mock cannot match "/" inside a path parameter (journal "theses/<id>").
      .map((p: any) => String(p.schema.example ?? "BBCA").split("/")[0]);
    if (op.requestBody) args.push(op.requestBody.content["application/json"].example ?? {});
    // Writes always take a body; the mock rejects one the spec does not declare.
    else if (["POST", "PUT", "PATCH"].includes(method)) args.push(undefined);
    const q: Record<string, unknown> = {};
    for (const p of op.parameters) if (p.in === "query" && p.required) q[p.name] = p.schema.example ?? "BBCA,BBRI";
    args.push(q);
    const r = await fn.apply(target, args);
    expect(r.status).toBe(200);
    if (method !== "DELETE") expect(r.data).not.toBeNull(); // DELETE /me/alerts/{id} answers data: null
    // /quota/estimate is free and carries no billing block; the credit header is always present.
    expect(r.billing.charged).toBeDefined();
  });

  it("429 from mock is RateLimitedError", async () => {
    const c429 = new PTB({
      apiKey: "ptbk_test_dummy",
      baseUrl: MOCK,
      maxRetries: 1,
      backoffBaseMs: 0,
      headers: { Prefer: "code=429" },
    });
    await expect(c429.stocks.quote("BBCA")).rejects.toBeInstanceOf(RateLimitedError);
  });
});
