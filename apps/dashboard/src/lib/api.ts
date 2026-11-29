/**
 * API client. The access token lives in memory only; on a 401 we try one cookie refresh and
 * replay the request. Response shapes are typed in `./types`; the dashboard does not import the
 * API package.
 */

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<RefreshOutcome> | null = null;
let onSessionLost: (() => void) | null = null;

/**
 * Result of a cookie refresh. Only `unauthenticated` ends the session; a transient failure
 * (server error, rate limit, network) keeps the user signed in and the caller retries later.
 */
export type RefreshOutcome =
  { ok: true; token: string } | { ok: false; reason: 'unauthenticated' | 'transient' };

/**
 * The refresh cookie is httpOnly, so this flag remembers that a session may exist. It stops the
 * anonymous login page from asking the server (and logging a 401) on every visit.
 */
const SESSION_FLAG = 'vamar_staff_session';
export function hasSessionFlag(): boolean {
  try {
    return localStorage.getItem(SESSION_FLAG) === '1';
  } catch {
    return true;
  }
}
export function setSessionFlag(on: boolean): void {
  try {
    if (on) localStorage.setItem(SESSION_FLAG, '1');
    else localStorage.removeItem(SESSION_FLAG);
  } catch {
    // storage unavailable: the refresh call is simply attempted on load
  }
}

/** When the current access token was received (ms since epoch); 0 without one. */
let accessTokenAt = 0;
export function setAccessToken(token: string | null) {
  accessToken = token;
  accessTokenAt = token ? Date.now() : 0;
}
/** How old the access token is, in ms (Infinity without one). */
export function accessTokenAge(): number {
  return accessToken ? Date.now() - accessTokenAt : Infinity;
}
export function getAccessToken() {
  return accessToken;
}
export function setSessionLostHandler(fn: () => void) {
  onSessionLost = fn;
}

const BASE = import.meta.env.VITE_API_BASE ?? '';

export async function refreshStaffSession(): Promise<RefreshOutcome> {
  refreshing ??= (async (): Promise<RefreshOutcome> => {
    try {
      const res = await fetch(`${BASE}/api/auth/staff/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (res.status === 401 || res.status === 403) {
        setSessionFlag(false);
        return { ok: false, reason: 'unauthenticated' };
      }
      if (!res.ok) return { ok: false, reason: 'transient' };
      const body: { accessToken: string; user: StaffUser } = await res.json();
      setAccessToken(body.accessToken);
      currentUser = body.user;
      setSessionFlag(true);
      return { ok: true, token: body.accessToken };
    } catch {
      return { ok: false, reason: 'transient' };
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor' | 'viewer';
}
let currentUser: StaffUser | null = null;
export function getCachedUser() {
  return currentUser;
}
export function setCachedUser(u: StaffUser | null) {
  currentUser = u;
}

const authFetch: typeof fetch = async (input, init) => {
  const run = (token: string | null) => {
    const headers = new Headers(init?.headers);
    if (token) headers.set('authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers, credentials: 'include' });
  };
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const isAuthCall = url.includes('/api/auth/staff/');
  // On load the page's queries start before the session is restored (child effects run before
  // AuthProvider's). They wait for that one refresh instead of going out without a token, failing
  // with 401 and starting a second refresh: one request and one 401 fewer per early query.
  const restored =
    accessToken === null && !isAuthCall && hasSessionFlag() ? await refreshStaffSession() : null;
  let res = await run(accessToken);
  if (res.status === 401 && !isAuthCall) {
    // Expired or missing access token: one cookie refresh, then replay. Only a refusal ends the
    // session; a server hiccup leaves the 401 to the caller's retry policy.
    // A refresh that just failed for this request is not tried again.
    const next = restored && !restored.ok ? restored : await refreshStaffSession();
    if (next.ok) {
      // Read the refused response before replacing it: an unread body keeps its request open in
      // the browser, one per page load that raced the session refresh.
      await res.arrayBuffer().catch(() => undefined);
      res = await run(next.token);
    } else if (next.reason === 'unauthenticated') onSessionLost?.();
  }
  return res;
};

/** JSON on success, ApiRequestError otherwise. */
async function unwrap<T>(res: Response): Promise<T> {
  if (res.ok) return await res.json();
  let body: ApiErrorBody | null = null;
  try {
    const parsed: ApiErrorBody = await res.json();
    body = parsed;
  } catch {
    // non-JSON error
  }
  const err = body?.error;
  if (err) throw new ApiRequestError(res.status, err.code, err.message, err.details);
  throw new ApiRequestError(res.status, 'http_error', res.statusText || 'Request failed');
}

/** Plain JSON helper for routes where the typed client is awkward (query strings, forms). */
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && typeof init.body === 'string') headers.set('content-type', 'application/json');
  const res = await authFetch(`${BASE}${path}`, { ...init, headers });
  return unwrap<T>(res);
}

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/**
 * Opens a file the API streams only to signed-in staff (attachments). A plain link cannot send
 * the Bearer token, so the file is fetched here and shown from a blob URL. The tab is opened
 * synchronously, inside the click, so pop-up blockers allow it; it is pointed at the file once it
 * has arrived, and closed again when the download fails.
 */
export async function openProtectedFile(
  path: string,
  file: { fileName?: string; mime?: string } = {},
): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const res = await authFetch(`${BASE}${path}`);
    if (!res.ok) await unwrap(res);
    const blob = await res.blob();
    // An empty name or type (older rows) falls back like a missing one.
    const name = file.fileName === undefined || file.fileName === '' ? 'file' : file.fileName;
    const type =
      file.mime !== undefined && file.mime !== ''
        ? file.mime
        : blob.type !== ''
          ? blob.type
          : 'application/octet-stream';
    const named = new File([blob], name, { type });
    const url = URL.createObjectURL(named);
    if (tab) tab.location.href = url;
    else {
      // Pop-ups blocked: save the file under its own name instead.
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    // The tab has loaded the file well before this; the URL is released to free the memory.
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
