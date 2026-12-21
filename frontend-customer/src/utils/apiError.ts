import axios from 'axios'

export interface ApiErrorInfo {
  code: string
  status: number | null
  message: string
}

/** Normalises axios/backend errors `{ error, code, details? }` into a code we can translate. */
export function parseApiError(e: unknown): ApiErrorInfo {
  if (axios.isAxiosError(e)) {
    const data = e.response?.data as { error?: string; code?: string } | undefined
    if (!e.response) return { code: 'NETWORK', status: null, message: e.message }
    return { code: data?.code ?? 'UNKNOWN', status: e.response.status, message: data?.error ?? e.message }
  }
  return { code: 'UNKNOWN', status: null, message: e instanceof Error ? e.message : String(e) }
}

export const KNOWN_ERROR_CODES = [
  'SESSION_CLOSED',
  'SESSION_EXPIRED',
  'SESSION_NOT_FOUND',
  'MENU_SOLD_OUT',
  'MENU_NOT_ORDERABLE',
  'INVALID_QUANTITY',
  'DEVICE_REQUIRED',
  'DEVICE_NOT_APPROVED',
  'DEVICE_REJECTED',
  'NETWORK',
] as const
