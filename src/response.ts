/**
 * Credits charged for a request, in one camelCase shape. Built from the response `billing` block and the
 * `X-PTB-Credits-*` headers; the untouched server body is in `PTBResponse.body`.
 */
export interface Billing {
  /** Credits charged by this request: `billing.credits_charged`, else the `X-PTB-Credits-Charged` header. */
  charged?: number;
  /** Credits left: the `X-PTB-Credits-Remaining` header, else `billing.balance_after`. */
  remaining?: number;
  /** `billing.balance_after` as sent in the body. */
  balanceAfter?: number;
  /** `true` when the account is not charged (internal accounts). */
  free?: boolean;
  /** Billing rule applied, e.g. "1 kredit per hit". */
  rule?: string;
  /** New trades billed (live order-flow endpoints): `billing.trades_billed`. */
  tradesBilled?: number;
}

export interface Meta {
  symbol?: string;
  date?: string;
  session_status?: "LIVE" | "CLOSED" | "PRE_OPEN" | "BREAK";
  limit?: number;
  returned?: number;
  next_cursor?: string | null;
  has_more?: boolean;
  schema_version?: string;
  [k: string]: unknown;
}

export interface RateLimitInfo {
  limit?: number;
  remaining?: number;
  reset?: number;
}

/** A decoded API response. `data` is `null` when `notModified` (HTTP 304, 0 Kredit). */
export interface PTBResponse<T> {
  data: T | null;
  meta: Meta;
  billing: Billing;
  /** `RateLimit-*` headers. */
  rateLimit: RateLimitInfo;
  requestId?: string;
  etag?: string;
  status: number;
  notModified: boolean;
  headers: Headers;
  /** The decoded body exactly as the server sent it (snake_case wire format), or the text for non-JSON bodies. */
  body: unknown;
}

export function nextCursor(meta: Meta): string | undefined {
  if (meta.has_more === false) return undefined;
  return meta.next_cursor ?? undefined;
}
