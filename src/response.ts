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
  /** @deprecated Legacy `billing.trades_billed`; the API no longer sends it since live REST is billed per hit (0.4.2). Use `meta.live_window`. */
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
  /**
   * Today's session on the trade endpoints (trades, trades/summary, orderflow, big-trades,
   * volume-profile, auction, flow-summary, pressure): the trades used by this hit (at most 1,000,
   * 5 Kredit per hit). Fetch older trades with `before_seq: next_before_seq` (5 Kredit per page).
   */
  live_window?: LiveWindow;
  [k: string]: unknown;
}

export interface LiveWindow {
  from_seq: number;
  to_seq: number;
  trades: number;
  session_trades: number;
  has_older: boolean;
  next_before_seq: number | null;
}

export interface RateLimitInfo {
  limit?: number;
  remaining?: number;
  reset?: number;
}

/** A decoded API response. `data` is `null` when `notModified` (HTTP 304, billed like a full response). */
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
