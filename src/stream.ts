import type WebSocket from "ws";
import { PTBError } from "./errors.js";
import { VERSION } from "./version.js";

export const DEFAULT_STREAM_URL = "wss://api.papertobillion.com/v1/stream";
/** Channels defined in spec/asyncapi.json */
export const CHANNELS = [
  "trades",
  "orderflow",
  "orderbook",
  "heatmap",
  "bigtrades",
  "bookevents",
  "quote",
  "index",
  "market",
  "picks",
] as const;
export type Channel = (typeof CHANNELS)[number];
/** The server accepts `op: resume` only for `trades` (it answers `invalid_resume` for any other channel). */
const RESUMABLE = new Set<string>(["trades"]);

export interface StreamEvent<D = Record<string, unknown>> {
  type: "event";
  channel: Channel;
  symbol?: string;
  seq?: number;
  time?: string;
  schema_version?: string;
  data: D;
}
export interface StreamErrorMessage {
  type: "error";
  error?: { code?: string; message?: string };
  [k: string]: unknown;
}
export type StreamMessage = StreamEvent | StreamErrorMessage | { type: string; [k: string]: unknown };

export interface StreamOptions {
  apiKey?: string;
  url?: string;
  /** Idle ms before sending `{"op":"ping"}` (default 20000). */
  pingIntervalMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  /** Give up after this many consecutive failed reconnects (default: never). */
  maxReconnects?: number;
}

export class StreamError extends PTBError {
  readonly code?: string;
  constructor(readonly payload: StreamErrorMessage) {
    super(`stream error ${payload.error?.code}: ${payload.error?.message}`);
    this.code = payload.error?.code;
  }
}

type WSCtor = typeof WebSocket;
let wsCtor: Promise<WSCtor> | undefined;
/** `ws` is an optional peer dependency, loaded on the first connect. */
function loadWS(): Promise<WSCtor> {
  wsCtor ??= import("ws").then(
    (m) => ((m as { default?: WSCtor }).default ?? (m as unknown as WSCtor)) as WSCtor,
    () => {
      wsCtor = undefined;
      throw new PTBError('Stream needs the "ws" package (optional peer dependency): npm install ws');
    },
  );
  return wsCtor;
}
const WS_OPEN = 1;

type Listener = (m: StreamMessage) => void;

function env(name: string): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
}

/**
 * WebSocket client for `/v1/stream` with automatic reconnect. After a reconnect every channel is
 * re-subscribed; `trades` (the only resumable channel) is first resumed from the last `seq`.
 *
 * ```ts
 * const s = new Stream();
 * s.subscribe("trades", ["BBCA"]);
 * for await (const m of s) if (m.type === "event") console.log(m);
 * ```
 */
export class Stream implements AsyncIterable<StreamMessage> {
  readonly url: string;
  /** Last seq seen per `${channel}:${symbol}` */
  readonly lastSeq = new Map<string, number>();
  #connects = 0;
  /** Successful connections so far (1 after the first connect, +1 per reconnect). */
  get connects(): number {
    return this.#connects;
  }
  private connecting = false;
  private readonly key: string;
  private readonly opts: Required<Omit<StreamOptions, "apiKey" | "url" | "maxReconnects">> & { maxReconnects?: number };
  private readonly subs = new Map<
    string,
    { channel: string; tf?: string; symbols: Set<string>; extra: Record<string, unknown> }
  >();
  private ws?: WebSocket;
  private closed = false;
  private failures = 0;
  private pingTimer?: ReturnType<typeof setTimeout>;
  private readonly listeners = new Set<Listener>();
  private readonly queue: StreamMessage[] = [];
  private waiter?: { resolve: (v: IteratorResult<StreamMessage>) => void; reject: (e: Error) => void };
  private failErr?: Error;

  constructor(options: StreamOptions = {}) {
    const key = options.apiKey ?? env("PTB_API_KEY");
    if (!key) throw new PTBError("API key missing: pass { apiKey } or set the PTB_API_KEY environment variable");
    this.key = key;
    this.url = options.url ?? env("PTB_STREAM_URL") ?? DEFAULT_STREAM_URL;
    this.opts = {
      pingIntervalMs: options.pingIntervalMs ?? 20_000,
      backoffBaseMs: options.backoffBaseMs ?? 500,
      backoffMaxMs: options.backoffMaxMs ?? 30_000,
      maxReconnects: options.maxReconnects,
    };
  }

  /** Register a callback for every message (alternative to `for await`). Returns an unsubscribe function. */
  on(fn: Listener): () => void {
    this.listeners.add(fn);
    this.ensure();
    return () => this.listeners.delete(fn);
  }

  subscribe(channel: Channel | string, symbols: string[] = [], opts: { tf?: string; [k: string]: unknown } = {}): void {
    const { tf, ...extra } = opts;
    const k = `${channel}|${tf ?? ""}`;
    const s = this.subs.get(k) ?? { channel, tf, symbols: new Set<string>(), extra: {} };
    for (const sym of symbols) s.symbols.add(sym.toUpperCase());
    Object.assign(s.extra, extra);
    this.subs.set(k, s);
    this.send(
      this.op(
        "subscribe",
        channel,
        symbols.map((x) => x.toUpperCase()),
        tf,
        extra,
      ),
    );
    this.ensure();
  }

  unsubscribe(channel: Channel | string, symbols: string[] = [], opts: { tf?: string } = {}): void {
    const k = `${channel}|${opts.tf ?? ""}`;
    const s = this.subs.get(k);
    const up = symbols.map((x) => x.toUpperCase());
    if (s) {
      if (up.length) for (const x of up) s.symbols.delete(x);
      else s.symbols.clear();
      if (!s.symbols.size) this.subs.delete(k);
    }
    for (const x of up) this.lastSeq.delete(`${channel}:${x}`);
    this.send(this.op("unsubscribe", channel, up, opts.tf, {}));
  }

  /**
   * Explicitly resume one `trades` symbol from `fromSeq` (normally automatic after reconnect).
   * Only `trades` can be resumed; other channels throw.
   */
  resume(channel: Channel | string, symbol: string, fromSeq: number): void {
    if (!RESUMABLE.has(channel)) throw new Error(`resume is only supported for channel "trades", not "${channel}"`);
    this.lastSeq.set(`${channel}:${symbol.toUpperCase()}`, fromSeq);
    this.send({ op: "resume", channel, symbol: symbol.toUpperCase(), from_seq: fromSeq });
    this.ensure();
  }

  /** Close the socket. A pending `for await` ends; if the stream gave up, the iterator rejects with the error. */
  close(): void {
    this.closed = true;
    clearTimeout(this.pingTimer);
    this.ws?.close();
    this.ws = undefined;
    const w = this.waiter;
    this.waiter = undefined;
    if (w && this.failErr) w.reject(this.failErr);
    else w?.resolve({ value: undefined, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<StreamMessage> {
    this.ensure();
    return {
      next: () => {
        if (this.queue.length) return Promise.resolve({ value: this.queue.shift()!, done: false });
        if (this.failErr) return Promise.reject(this.failErr);
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve, reject) => {
          this.waiter = { resolve, reject };
        });
      },
      return: () => {
        this.close();
        return Promise.resolve({ value: undefined, done: true });
      },
    };
  }

  // -- internals -----------------------------------------------------------
  private op(op: string, channel: string, symbols: string[], tf: string | undefined, extra: Record<string, unknown>) {
    const m: Record<string, unknown> = { op, channel };
    if (symbols.length) m.symbols = symbols;
    if (tf) m.tf = tf;
    return Object.assign(m, extra);
  }

  private send(m: Record<string, unknown>): void {
    if (this.ws?.readyState === WS_OPEN) this.ws.send(JSON.stringify(m));
  }

  private ensure(): void {
    if (!this.ws && !this.closed && !this.connecting) void this.connect();
  }

  private emit(m: StreamMessage): void {
    for (const l of this.listeners) l(m);
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = undefined;
      w.resolve({ value: m, done: false });
    } else if (this.listeners.size === 0) {
      this.queue.push(m);
    }
  }

  private schedulePing(): void {
    clearTimeout(this.pingTimer);
    this.pingTimer = setTimeout(() => {
      this.send({ op: "ping" });
      this.schedulePing();
    }, this.opts.pingIntervalMs);
  }

  private fail(err: Error): void {
    this.failErr = err;
    this.close();
  }

  private async connect(): Promise<void> {
    this.connecting = true;
    let WS: WSCtor;
    try {
      WS = await loadWS();
    } catch (e) {
      this.connecting = false;
      this.fail(e as Error);
      return;
    }
    this.connecting = false;
    if (this.closed || this.ws) return;
    const ws = new WS(this.url, {
      headers: { Authorization: `Bearer ${this.key}`, "User-Agent": `ptb-sdk-js/${VERSION}` },
    });
    this.ws = ws;
    ws.on("open", () => {
      this.#connects++;
      // Same order as the official guide: resume trades we already saw, then subscribe everything.
      for (const s of this.subs.values()) {
        for (const sym of [...s.symbols].sort()) {
          const seq = this.lastSeq.get(`${s.channel}:${sym}`);
          if (seq !== undefined && RESUMABLE.has(s.channel))
            this.send({ op: "resume", channel: s.channel, symbol: sym, from_seq: seq });
        }
        this.send(this.op("subscribe", s.channel, [...s.symbols].sort(), s.tf, s.extra));
      }
      this.schedulePing();
    });
    ws.on("message", (raw) => {
      let m: StreamMessage;
      try {
        m = JSON.parse(String(raw));
      } catch {
        return;
      }
      this.failures = 0;
      this.schedulePing();
      if (m.type === "pong") return;
      if (m.type === "event") {
        const e = m as StreamEvent;
        if (typeof e.seq === "number") this.lastSeq.set(`${e.channel}:${e.symbol ?? ""}`, e.seq);
      }
      this.emit(m);
    });
    ws.on("unexpected-response", (_req, res) => {
      if (res.statusCode === 401) {
        this.fail(new StreamError({ type: "error", error: { code: "unauthorized", message: "key rejected" } }));
      }
    });
    ws.on("error", () => {
      /* handled by close */
    });
    ws.on("close", () => {
      clearTimeout(this.pingTimer);
      if (this.ws === ws) this.ws = undefined;
      if (this.closed) return;
      if (this.opts.maxReconnects !== undefined && this.failures >= this.opts.maxReconnects) {
        this.fail(
          new StreamError({
            type: "error",
            error: { code: "max_reconnects", message: `gave up after ${this.failures} failed reconnects` },
          }),
        );
        return;
      }
      const d =
        Math.min(this.opts.backoffMaxMs, this.opts.backoffBaseMs * 2 ** this.failures) * (0.5 + Math.random() / 2);
      this.failures++;
      setTimeout(() => this.ensure(), d);
    });
  }
}
