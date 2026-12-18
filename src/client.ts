import { type Endpoints, buildEndpoints } from "./endpoints.js";
import type { PTBResponse } from "./response.js";
import { type ClientOptions, type LiveWindowsOptions, type RequestOptions, Transport } from "./transport.js";

type Built = ReturnType<typeof buildEndpoints>;

/**
 * Client for the PTB Public API.
 *
 * ```ts
 * import { PTB } from "ptb-sdk";
 * const ptb = new PTB(); // reads PTB_API_KEY
 * const q = await ptb.stocks.quote("BBCA");
 * ```
 */
export class PTB implements Endpoints {
  readonly #transport: Transport;
  readonly account!: Built["account"];
  readonly quota!: Built["quota"];
  readonly me!: Built["me"];
  readonly reference!: Built["reference"];
  readonly market!: Built["market"];
  readonly indices!: Built["indices"];
  readonly stocks!: Built["stocks"];
  readonly brokers!: Built["brokers"];
  readonly radar!: Built["radar"];
  readonly rankings!: Built["rankings"];
  readonly picks!: Built["picks"];
  readonly compare!: Built["compare"];
  readonly batch!: Built["batch"];
  readonly guide!: Built["guide"];
  readonly screener!: Built["screener"];

  constructor(options: ClientOptions = {}) {
    this.#transport = new Transport(options);
    Object.assign(this, buildEndpoints(this.#transport));
  }

  /** Low-level call for any `/v1` path (e.g. a newer endpoint not yet in the SDK). */
  request<T = unknown>(
    method: string,
    path: string,
    params?: Record<string, unknown>,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<PTBResponse<T>> {
    return this.#transport.request<T>(method, path, params, body, options);
  }

  /**
   * Walks today's session backwards, one live window (at most 1,000 trades) per page, for the trade
   * endpoints that return `meta.live_window`: `/stocks/{symbol}/trades`, `trades/summary`, `orderflow`,
   * `big-trades`, `volume-profile`, `auction`, `flow-summary`, `pressure`.
   *
   * **Cost:** every page is a separate 5 Kredit hit, so `maxPages` is required (below 1 means 1). Each next
   * page repeats the request with `before_seq = meta.live_window.next_before_seq`. Stops after `maxPages`,
   * when `has_older` is false or `next_before_seq` is null, or when the response has no `live_window`
   * (finished session: that one response is yielded; use the `*Iter` methods for its `next_cursor` pages).
   *
   * ```ts
   * for await (const res of ptb.liveWindows("/stocks/BBCA/trades", {}, { maxPages: 3 })) {
   *   console.log(res.meta.live_window?.from_seq, res.data);
   * }
   * ```
   */
  liveWindows<T = unknown>(
    path: string,
    params: Record<string, unknown>,
    options: LiveWindowsOptions,
  ): AsyncGenerator<PTBResponse<T>> {
    return this.#transport.liveWindows<T>(path, params, options);
  }

  /** Unparsed fetch Response (no JSON parsing). No retries. */
  raw(method: string, path: string, params?: Record<string, unknown>, options?: RequestOptions): Promise<Response> {
    return this.#transport.raw(method, path, params, options);
  }
}
