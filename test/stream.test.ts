import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { Stream, StreamError, type StreamMessage } from "../src/index.js";

let wss: WebSocketServer;
let url: string;
let ops: [number, any][];
let auth: (string | undefined)[];
let conns: number;

beforeEach(async () => {
  ops = [];
  auth = [];
  conns = 0;
  wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((r) => wss.once("listening", r));
  url = `ws://127.0.0.1:${(wss.address() as { port: number }).port}`;
  wss.on("connection", (ws, req) => {
    const conn = ++conns;
    auth.push(req.headers.authorization);
    let seq = 0;
    ws.on("message", (raw) => {
      const m = JSON.parse(String(raw));
      ops.push([conn, m]);
      if (m.op === "subscribe") {
        for (let i = 0; i < 2; i++)
          ws.send(
            JSON.stringify({
              type: "event",
              channel: m.channel,
              symbol: m.symbols[0],
              seq: ++seq,
              data: { price: 9850 },
            }),
          );
        if (conn === 1 && (m.channel === "trades" || m.channel === "orderflow")) setTimeout(() => ws.terminate(), 20);
      } else if (m.op === "resume") {
        ws.send(JSON.stringify({ type: "event", channel: m.channel, symbol: m.symbol, seq: m.from_seq + 1, data: {} }));
        ws.send(JSON.stringify({ type: "error", error: { code: "insufficient_credits", message: "top up" } }));
      } else if (m.op === "ping") ws.send(JSON.stringify({ type: "pong" }));
    });
  });
});
afterEach(() => wss.close());

describe("Stream", () => {
  it("subscribes, reconnects and resumes from last seq", async () => {
    const s = new Stream({ apiKey: "ptbk_test_dummy", url, backoffBaseMs: 10 });
    s.subscribe("trades", ["bbca"]);
    const got: StreamMessage[] = [];
    for await (const m of s) {
      got.push(m);
      if (m.type === "error") break;
    }
    expect(auth[0]).toBe("Bearer ptbk_test_dummy");
    expect(conns).toBe(2);
    expect(s.connects).toBe(2);
    expect(() => {
      (s as unknown as { connects: number }).connects = 9;
    }).toThrow(TypeError);
    const first = ops.filter(([c]) => c === 1).map(([, m]) => m);
    const second = ops.filter(([c]) => c === 2).map(([, m]) => m);
    expect(first[0]).toEqual({ op: "subscribe", channel: "trades", symbols: ["BBCA"] });
    expect(second[0]).toEqual({ op: "resume", channel: "trades", symbol: "BBCA", from_seq: 2 });
    expect(second[1].op).toBe("subscribe");
    expect(
      got
        .filter((m) => m.type === "event")
        .map((m: any) => m.seq)
        .slice(0, 3),
    ).toEqual([1, 2, 3]);
  });

  it("resumes only trades after reconnect; other channels are re-subscribed", async () => {
    const s = new Stream({ apiKey: "ptbk_test_dummy", url, backoffBaseMs: 10 });
    s.subscribe("orderflow", ["TLKM"]);
    let events = 0;
    for await (const m of s) {
      if (m.type === "event" && ++events >= 4) break;
    }
    s.close();
    expect(conns).toBe(2);
    expect(s.lastSeq.get("orderflow:TLKM")).toBeDefined();
    expect(ops.some(([, m]) => m.op === "resume")).toBe(false);
    const second = ops.filter(([c]) => c === 2).map(([, m]) => m);
    expect(second[0]).toEqual({ op: "subscribe", channel: "orderflow", symbols: ["TLKM"] });
  });

  it("rejects explicit resume for non-trades channels", () => {
    const s = new Stream({ apiKey: "ptbk_test_dummy", url });
    expect(() => s.resume("orderflow", "TLKM", 5)).toThrow();
    s.close();
  });

  it("sends ping when idle and supports unsubscribe", async () => {
    const s = new Stream({ apiKey: "ptbk_test_dummy", url, pingIntervalMs: 30 });
    const off = s.on(() => {});
    await new Promise((r) => setTimeout(r, 150));
    s.subscribe("quote", ["BBRI"]);
    await new Promise((r) => setTimeout(r, 50));
    s.unsubscribe("quote", ["BBRI"]);
    await new Promise((r) => setTimeout(r, 50));
    off();
    s.close();
    expect(ops.some(([, m]) => m.op === "ping")).toBe(true);
    expect(ops.map(([, m]) => m)).toContainEqual({ op: "unsubscribe", channel: "quote", symbols: ["BBRI"] });
    expect(s.lastSeq.size).toBe(0);
  });

  it("gives up after maxReconnects and rejects the iterator with StreamError", async () => {
    // Nothing listens on this port: every connect fails.
    const s = new Stream({
      apiKey: "ptbk_test_dummy",
      url: "ws://127.0.0.1:9/v1/stream",
      backoffBaseMs: 1,
      maxReconnects: 2,
    });
    s.subscribe("trades", ["BBCA"]);
    const it = s[Symbol.asyncIterator]();
    const e = await it.next().then(
      () => undefined,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(StreamError);
    expect((e as StreamError).code).toBe("max_reconnects");
    expect(s.connects).toBe(0);
  });
});
