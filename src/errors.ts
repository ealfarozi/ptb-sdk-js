/** Base class for every error raised by the SDK. */
export class PTBError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** The request could not reach the API (network failure or timeout). */
export class PTBConnectionError extends PTBError {}

export interface APIErrorInit {
  status: number;
  code?: string;
  docsUrl?: string;
  requestId?: string;
  retryAfter?: number;
  body?: unknown;
}

/** The API answered with `{"error": {...}, "request_id": ...}`. */
export class APIError extends PTBError {
  static readonly defaultCode: string = "api_error";
  readonly status: number;
  readonly code: string;
  readonly docsUrl?: string;
  readonly requestId?: string;
  readonly retryAfter?: number;
  readonly body?: unknown;
  constructor(message: string, init: APIErrorInit) {
    super(message);
    this.status = init.status;
    this.code = init.code ?? (new.target as typeof APIError).defaultCode;
    this.docsUrl = init.docsUrl;
    this.requestId = init.requestId;
    this.retryAfter = init.retryAfter;
    this.body = init.body;
  }
  override toString(): string {
    return `[${this.status} ${this.code}] ${this.message}${this.requestId ? ` (request_id=${this.requestId})` : ""}`;
  }
}

export class InvalidParamsError extends APIError {
  static override readonly defaultCode: string = "invalid_params";
}
export class RangeTooLargeError extends InvalidParamsError {
  static override readonly defaultCode: string = "range_too_large";
}
export class UnauthorizedError extends APIError {
  static override readonly defaultCode: string = "unauthorized";
}
export class InsufficientCreditsError extends APIError {
  static override readonly defaultCode: string = "insufficient_credits";
}
export class NotFoundError extends APIError {
  static override readonly defaultCode: string = "not_found";
}
export class SymbolNotFoundError extends NotFoundError {
  static override readonly defaultCode: string = "symbol_not_found";
}
export class RateLimitedError extends APIError {
  static override readonly defaultCode: string = "rate_limited";
}
/**
 * HTTP 503 `preparing`: data is being prepared; retried automatically until `maxRetries`.
 * Older servers answered HTTP 202 `data_preparing`; both are mapped here.
 */
export class DataPreparingError extends APIError {
  static override readonly defaultCode: string = "preparing";
}
export class ServerError extends APIError {
  static override readonly defaultCode: string = "server_error";
}

export const ERROR_CODES: Record<string, typeof APIError> = {
  invalid_params: InvalidParamsError,
  range_too_large: RangeTooLargeError,
  unauthorized: UnauthorizedError,
  insufficient_credits: InsufficientCreditsError,
  symbol_not_found: SymbolNotFoundError,
  rate_limited: RateLimitedError,
  preparing: DataPreparingError,
  data_preparing: DataPreparingError, // legacy (HTTP 202)
};

const BY_STATUS: Record<number, typeof APIError> = {
  202: DataPreparingError,
  400: InvalidParamsError,
  401: UnauthorizedError,
  402: InsufficientCreditsError,
  404: NotFoundError,
  429: RateLimitedError,
};

export function errorFromResponse(status: number, body: unknown, requestId?: string, retryAfter?: number): APIError {
  const b = (body && typeof body === "object" ? body : {}) as { error?: Record<string, string>; request_id?: string };
  const e = b.error && typeof b.error === "object" ? b.error : {};
  const Cls = ERROR_CODES[e.code ?? ""] ?? BY_STATUS[status] ?? (status >= 500 ? ServerError : APIError);
  return new Cls(e.message ?? `HTTP ${status}`, {
    status,
    code: e.code,
    docsUrl: e.docs_url,
    requestId: b.request_id ?? requestId,
    retryAfter,
    body,
  });
}
