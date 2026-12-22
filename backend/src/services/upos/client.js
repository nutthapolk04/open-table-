'use strict';
const crypto = require('node:crypto');

const DEFAULT_TIMEOUT_MS = 8000;

class UposError extends Error {
    constructor({ status = 0, code = 'UPOS_ERROR', message = 'UPOS request failed', traceId = null, retryAfter = null, details = null } = {}) {
        super(message);
        this.name = 'UposError';
        this.status = status;
        this.code = code;
        this.traceId = traceId;
        this.retryAfter = retryAfter; // seconds, only meaningful for 429
        this.details = details;
    }
}

const STATUS_CODES = {
    400: 'VALIDATION_ERROR', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'RESOURCE_NOT_FOUND',
    409: 'CONFLICT', 422: 'VALIDATION_ERROR', 429: 'TOO_MANY_REQUESTS',
    502: 'UPSTREAM_UNAVAILABLE', 503: 'UPSTREAM_UNAVAILABLE', 504: 'UPSTREAM_UNAVAILABLE',
};

function uposEnabled(env = process.env) {
    return Boolean(env.UPOS_GATEWAY_URL && env.UPOS_TOKEN);
}

function parseRetryAfter(value, now = Date.now()) {
    if (value == null || value === '') return null;
    const secs = Number(value);
    if (Number.isFinite(secs)) return Math.max(0, secs);
    const at = Date.parse(value);
    return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000));
}

function buildUrl(base, path, query) {
    const root = String(base).replace(/\/+$/, '').replace(/\/api\/v1$/, '') + '/api/v1';
    const url = new URL(root + path);
    for (const [k, v] of Object.entries(query || {})) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    return url.toString();
}

// Config (URL, token) is read from env at CALL time and never logged or placed in errors.
function createClient({ fetch: fetchImpl, env, timeoutMs } = {}) {
    const getEnv = () => env || process.env;

    async function send(method, path, { query, body } = {}) {
        const e = getEnv();
        if (!uposEnabled(e)) {
            throw new UposError({ code: 'UPOS_NOT_CONFIGURED', message: 'UPOS_GATEWAY_URL / UPOS_TOKEN are not set' });
        }
        const doFetch = fetchImpl || globalThis.fetch;
        const limit = timeoutMs ?? (Number(e.UPOS_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);
        const requestId = crypto.randomUUID();
        const headers = { Accept: 'application/json', Authorization: `Bearer ${e.UPOS_TOKEN}`, 'X-Request-Id': requestId };
        if (body !== undefined) headers['Content-Type'] = 'application/json';

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), limit);
        let res;
        try {
            res = await doFetch(buildUrl(e.UPOS_GATEWAY_URL, path, query), {
                method, headers, signal: ctrl.signal,
                body: body === undefined ? undefined : JSON.stringify(body),
            });
        } catch (err) {
            if (ctrl.signal.aborted || err?.name === 'AbortError') {
                throw new UposError({ code: 'UPOS_TIMEOUT', message: `UPOS request timed out after ${limit}ms`, traceId: requestId });
            }
            throw new UposError({ code: 'UPOS_UNREACHABLE', message: 'UPOS gateway unreachable', traceId: requestId });
        } finally {
            clearTimeout(timer);
        }

        const text = await res.text().catch(() => '');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }

        if (!res.ok) {
            const err = json && typeof json === 'object' ? json.error : null;
            throw new UposError({
                status: res.status,
                code: err?.code || STATUS_CODES[res.status] || (res.status >= 500 ? 'INTERNAL_ERROR' : 'UPOS_ERROR'),
                message: err?.message || `UPOS responded ${res.status}`,
                details: err?.details ?? null,
                traceId: err?.traceId || res.headers.get('x-request-id') || requestId,
                retryAfter: res.status === 429 ? parseRetryAfter(res.headers.get('retry-after')) : null,
            });
        }
        if (json === null) {
            throw new UposError({ status: res.status, code: 'UPOS_BAD_RESPONSE', message: 'UPOS returned a non-JSON body', traceId: requestId });
        }
        return json;
    }

    const unwrap = (json) => (json && typeof json === 'object' && !Array.isArray(json) && 'data' in json ? json.data : json);

    return {
        // GET -> unwrapped `data` (falls back to the raw body when there is no envelope).
        get: async (path, query) => unwrap(await send('GET', path, { query })),
        // GET -> { data, total, page, limit } for paginated endpoints.
        getPage: async (path, query) => {
            const json = await send('GET', path, { query });
            return { data: unwrap(json), total: json?.total ?? null, page: json?.page ?? null, limit: json?.limit ?? null };
        },
        // Read-only layer: the one POST is a check (verify-supervisor). Do not add general POST helpers.
        post: async (path, body) => unwrap(await send('POST', path, { body })),
    };
}

module.exports = { createClient, UposError, uposEnabled, parseRetryAfter, buildUrl, DEFAULT_TIMEOUT_MS };
