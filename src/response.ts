/** The `billing` block of a response plus the credit headers. */
export interface Billing {
  credits_charged?: number;
  balance_after?: number;
  free?: boolean;
  rule?: string;
  /** `X-PTB-Credits-Charged` header */
  headerCharged?: number;
  /** `X-PTB-Credits-Remaining` header */
  headerRemaining?: number;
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
  rateLimit: RateLimitInfo;
  requestId?: string;
  etag?: string;
  status: number;
  notModified: boolean;
  headers: Headers;
}

export function nextCursor(meta: Meta): string | undefined {
  if (meta.has_more === false) return undefined;
  return meta.next_cursor ?? undefined;
}
