import { type Endpoints, buildEndpoints } from "./endpoints.js";
import type { PTBResponse } from "./response.js";
import { type ClientOptions, type RequestOptions, Transport } from "./transport.js";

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

  /** Unparsed fetch Response (no JSON parsing). No retries. */
  raw(method: string, path: string, params?: Record<string, unknown>, options?: RequestOptions): Promise<Response> {
    return this.#transport.raw(method, path, params, options);
  }
}
