import axios from "axios";

export interface ApiErrorInfo {
  status?: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

// Normalises backend errors `{ error, code, details }` (and network failures).
export function parseApiError(err: unknown): ApiErrorInfo {
  if (err instanceof PosApiError) {
    return { status: err.status, code: err.code, message: err.message, details: err.details };
  }
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | { error?: string; code?: string; details?: Record<string, unknown> }
      | undefined;
    return {
      status: err.response?.status,
      code: data?.code ?? (err.response ? "HTTP_ERROR" : "NETWORK_ERROR"),
      message: data?.error ?? err.message,
      details: data?.details,
    };
  }
  return { code: "UNKNOWN", message: err instanceof Error ? err.message : String(err) };
}

export class PosApiError extends Error implements ApiErrorInfo {
  status?: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(info: ApiErrorInfo) {
    super(info.message);
    this.status = info.status;
    this.code = info.code;
    this.details = info.details;
  }
}

/**
 * Backend error codes the POS knows how to word. Each one has a message under `errors.<CODE>` in
 * both locales (see useErrorText); anything else falls back to the server's own text.
 */
export const KNOWN_ERROR_CODES = [
  "TABLE_OCCUPIED",
  "TOO_MANY_GUESTS",
  "INVALID_GUESTS",
  "HAS_ITEMS",
  "INVALID_PAYMENT_KIND",
  "PAYMENT_KIND_DISABLED",
  "BILL_CHANGED",
  "BILL_NOT_PENDING",
  "BILL_NOT_FOUND",
  "BILL_NOT_PAID",
  "SUPERVISOR_CODE_REQUIRED",
  "SUPERVISOR_CODE_INVALID",
  "TOO_MANY_ATTEMPTS",
  "ITEM_CHANGED",
  "INVALID_SESSION_IDS",
  "SESSION_NOT_FOUND",
] as const;

export type KnownErrorCode = (typeof KNOWN_ERROR_CODES)[number];

/** True when the cashier has to enter (or re-enter) a supervisor code to go on. */
export function isSupervisorError(err: unknown): boolean {
  const code = parseApiError(err).code;
  return code === "SUPERVISOR_CODE_REQUIRED" || code === "SUPERVISOR_CODE_INVALID";
}
