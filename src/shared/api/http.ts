import { Platform } from 'react-native';
import { API_BASE_URL, isApiConfigured, REQUEST_TIMEOUT_MS } from './config';
import { clearTokens, loadTokens, saveTokens, tokenRevision } from './tokens';

/**
 * Normalized API failure. `status` is the HTTP status, or 0 for a transport
 * failure (offline, DNS, CORS, timeout) — see `isNetworkError`.
 */
export class ApiError extends Error {
  status: number;
  payload: unknown;
  constructor(status: number, message: string, payload: unknown, readonly retryAfter: number | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }

  get code(): string | null {
    const p = this.payload as { code?: unknown } | null;
    return typeof p?.code === 'string' ? p.code : null;
  }

  get fieldErrors(): { attr: string | null; detail: string }[] {
    const errors = (this.payload as { errors?: unknown } | null)?.errors;
    if (!Array.isArray(errors)) return [];
    return errors.filter((e) => e && typeof e.detail === 'string').map((e) => ({
      attr: typeof e.attr === 'string' ? e.attr : null, detail: e.detail,
    }));
  }

  /** True when the request never reached the API. */
  get isNetworkError(): boolean {
    return this.status === 0;
  }

  /** True when the session is missing or expired. */
  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  /** True when the request reached the API and the API itself failed. */
  get isServerError(): boolean {
    return this.status >= 500;
  }
}

export type QueryValue = string | number | boolean | undefined | null | (string | number)[];

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** JSON body (ignored when `form` is set). */
  body?: unknown;
  /** multipart/form-data body. */
  form?: FormData;
  query?: Record<string, QueryValue>;
  /** Skip the Authorization header and the refresh retry (public endpoints). */
  anonymous?: boolean;
  /** Per-request timeout; defaults to REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Error shapes are not uniform across apps (spec §0.2): DRF `{field: [..]}`,
 * `{detail}`, `{error}`, `{success:false,message}`. Reduce them to one line.
 */
export function errorMessageFrom(payload: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!payload || typeof payload !== 'object') return fallback;
  const p = payload as Record<string, unknown>;
  for (const key of ['detail', 'error', 'message']) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  if (Array.isArray(p.errors)) {
    const details = p.errors.filter((e) => e && typeof e.detail === 'string');
    if (details.length) return details.map((e) => e.attr ? `${e.attr}: ${e.detail}` : e.detail).join(' · ');
  }
  const nfe = p.non_field_errors;
  if (Array.isArray(nfe) && typeof nfe[0] === 'string') return nfe[0];
  for (const [key, v] of Object.entries(p)) {
    if (Array.isArray(v) && typeof v[0] === 'string') return `${key}: ${v[0]}`;
    if (typeof v === 'string' && v.trim()) return `${key}: ${v}`;
  }
  return fallback;
}

export function buildQuery(query?: Record<string, QueryValue>): string {
  if (!query) return '';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length === 0) continue;
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v.join(','))}`);
    } else {
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Called when a refresh attempt fails — the session is unrecoverable. */
type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

type RefreshResult = 'success' | 'invalid' | 'temporary' | 'obsolete';
let refreshInFlight: Promise<RefreshResult> | null = null;

/**
 * Cross-site cookies are neither reliable nor required for the Vercel web app:
 * Chrome may block a credentialed request before it reaches the API. The app
 * persists the JWT pair and sends Bearer/refresh tokens explicitly, so cookies
 * are only enabled when frontend and API share an origin.
 */
function requestCredentials(): RequestCredentials {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'omit';
  try {
    return new URL(API_BASE_URL, window.location.origin).origin === window.location.origin ? 'include' : 'omit';
  } catch {
    return 'omit';
  }
}

/** POST /api/v1/auth/token/refresh/ (spec §1.6) — single-flight. */
async function refreshAccessToken(failedAccess: string | undefined): Promise<RefreshResult> {
  if (refreshInFlight) return refreshInFlight;
  const rotate = async (): Promise<RefreshResult> => {
    const tokens = await loadTokens(true);
    if (tokens?.access && tokens.access !== failedAccess) return 'success';
    if (!tokens?.refresh) return 'invalid';
    const revision = tokenRevision();
    const link = linkSignals(REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/token/refresh/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: requestCredentials(), body: JSON.stringify({ refresh: tokens.refresh }), signal: link.signal,
      });
      const latest = await loadTokens(true);
      if (revision !== tokenRevision() || latest?.refresh !== tokens.refresh) return 'obsolete';
      if (res.status === 401) { await clearTokens(); return 'invalid'; }
      if (!res.ok) return 'temporary';
      const data = await res.json() as { access?: unknown; refresh?: unknown };
      if (typeof data.access !== 'string' || !data.access || typeof data.refresh !== 'string' || !data.refresh) return 'temporary';
      if (revision !== tokenRevision()) return 'obsolete';
      await saveTokens({ access: data.access, refresh: data.refresh });
      return 'success';
    } catch { return 'temporary'; }
    finally { link.done(); }
  };
  refreshInFlight = (async () => {
    // Web Locks serialize rotation across same-origin tabs. Without a lock,
    // preserve credentials and ask for retry instead of racing a single-use token.
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (typeof navigator === 'undefined' || !navigator.locks) return 'temporary';
      return navigator.locks.request('dc-token-refresh', rotate);
    }
    return rotate();
  })();
  try { return await refreshInFlight; }
  finally { refreshInFlight = null; }
}

function linkSignals(timeoutMs: number, external?: AbortSignal): { signal: AbortSignal; done: () => void; timedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  if (external?.aborted) controller.abort();
  const onAbort = () => controller.abort();
  external?.addEventListener('abort', onAbort);
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
    timedOut: () => timedOut,
  };
}

/**
 * Typed fetch wrapper for the Django API: Bearer auth from stored tokens,
 * cookies on web (spec §0.1), one retry after a token refresh on 401, and an
 * `ApiError` with the parsed body for everything else.
 */
export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  if (!isApiConfigured) {
    throw new ApiError(0, 'The API address is not configured (EXPO_PUBLIC_API_BASE_URL).', null);
  }
  const url = `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}${buildQuery(opts.query)}`;
  const timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;

  let sentAccess: string | undefined;
  const doFetch = async (): Promise<Response> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (!opts.anonymous) {
      const tokens = await loadTokens();
      sentAccess = tokens?.access;
      if (tokens?.access) headers.Authorization = `Bearer ${tokens.access}`;
    }
    let body: BodyInit | undefined;
    if (opts.form) {
      // Let the platform set the multipart boundary.
      body = opts.form;
    } else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    const link = linkSignals(timeoutMs, opts.signal);
    try {
      return await fetch(url, {
        method: opts.method ?? 'GET',
        headers,
        body,
        credentials: requestCredentials(),
        signal: link.signal,
      });
    } catch (e) {
      if (link.timedOut()) throw new ApiError(0, 'The server took too long to answer. Please try again.', null);
      if (opts.signal?.aborted) throw e;
      throw new ApiError(0, 'Could not reach the server. Check your connection and try again.', null);
    } finally {
      link.done();
    }
  };

  let res = await doFetch();
  if (res.status === 401 && !opts.anonymous) {
    const refreshed = await refreshAccessToken(sentAccess);
    if (refreshed === 'temporary') throw new ApiError(0, 'Could not reach the server. Check your connection and try again.', null);
    if (refreshed === 'obsolete') throw new ApiError(0, 'Session changed. Please retry.', null);
    if (refreshed === 'invalid') onUnauthorized?.();
    if (refreshed === 'success') {
      res = await doFetch();
    }

  }

  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!res.ok) {
    const header = res.headers?.get('Retry-After');
    const seconds = header ? Number(header) : NaN;
    const date = header && !Number.isFinite(seconds) ? Date.parse(header) : NaN;
    const bodyRetry = (payload as { retry_after?: unknown } | null)?.retry_after;
    const retry = Number.isFinite(seconds) ? seconds : Number.isFinite(date) ? Math.ceil((date - Date.now()) / 1000)
      : typeof bodyRetry === 'number' ? bodyRetry : NaN;
    // A 5xx body describes the backend's internals ("connection refused" and
    // the like), which the user cannot act on; keep it on `payload` for logs.
    const message =
      res.status >= 500
        ? 'The server could not complete this request. Please try again in a moment.'
        : errorMessageFrom(payload, `Request failed (${res.status})`);
    throw new ApiError(res.status, message, payload,
      Number.isFinite(retry) ? Math.max(0, retry) : null);
  }
  return payload as T;
}

/** DRF PageNumberPagination envelope (spec §0.2). */
export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** Extract the `page` number from a DRF `next`/`previous` URL, if any. */
export function pageFromUrl(url: string | null): number | null {
  if (!url) return null;
  const m = /[?&]page=(\d+)/.exec(url);
  return m ? Number(m[1]) : null;
}

export function emptyPage<T>(): Paginated<T> {
  return { count: 0, next: null, previous: null, results: [] };
}

/** Some list endpoints return a bare array instead of the DRF envelope. */
export function toPage<T>(res: Paginated<T> | T[] | null | undefined): Paginated<T> {
  if (Array.isArray(res)) return { count: res.length, next: null, previous: null, results: res };
  if (res && Array.isArray(res.results)) return res;
  return emptyPage<T>();
}
