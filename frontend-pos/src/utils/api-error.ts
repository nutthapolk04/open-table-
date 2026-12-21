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
