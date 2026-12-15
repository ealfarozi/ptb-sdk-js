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
/** HTTP 403 `access_blocked`: the key or account is blocked. */
export class AccessBlockedError extends APIError {
  static override readonly defaultCode: string = "access_blocked";
}
/** HTTP 409 `idempotency_in_progress`: a request with the same Idempotency-Key is still running. */
export class IdempotencyInProgressError extends APIError {
  static override readonly defaultCode: string = "idempotency_in_progress";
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
 * Error code `preparing` (HTTP 503), or HTTP 202 after retries ran out: data is still being prepared.
 * Both are retried automatically (honouring `Retry-After`) before this is thrown.
 */
export class DataPreparingError extends APIError {
  static override readonly defaultCode: string = "preparing";
}
export class ServerError extends APIError {
  static override readonly defaultCode: string = "server_error";
}

/** Error codes the SDK maps to a dedicated class. Other codes from the server still arrive as `APIError.code`. */
export type ErrorCode =
  | "invalid_params"
  | "invalid_param"
  | "range_too_large"
  | "unauthorized"
  | "insufficient_credits"
  | "access_blocked"
  | "idempotency_in_progress"
  | "not_found"
  | "symbol_not_found"
  | "rate_limited"
  | "preparing";

/** @internal */
export const ERROR_CODES: Record<string, typeof APIError> = {
  invalid_params: InvalidParamsError,
  // Legacy singular spelling from older servers.
  invalid_param: InvalidParamsError,
  range_too_large: RangeTooLargeError,
  unauthorized: UnauthorizedError,
  insufficient_credits: InsufficientCreditsError,
  access_blocked: AccessBlockedError,
  idempotency_in_progress: IdempotencyInProgressError,
  symbol_not_found: SymbolNotFoundError,
  rate_limited: RateLimitedError,
  not_found: NotFoundError,
  preparing: DataPreparingError,
} satisfies Record<ErrorCode, typeof APIError>;

const BY_STATUS: Record<number, typeof APIError> = {
  202: DataPreparingError,
  400: InvalidParamsError,
  401: UnauthorizedError,
  402: InsufficientCreditsError,
  404: NotFoundError,
  429: RateLimitedError,
};

/** @internal */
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
