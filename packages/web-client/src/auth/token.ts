// Minimal client-side handling for a Gateway session token (see
// packages/web-server/src/auth.ts) — deliberately thin: this app has no
// login screen of its own, so a token is obtained elsewhere (an OIDC
// redirect, a `curl .../api/auth/login`, or claiming a pairing code) and
// just needs a place to live once you have it, and a way to attach it to
// the requests that need it.
//
// Stored in localStorage, not an HttpOnly cookie — a deliberate,
// discussed tradeoff, not an oversight: an HttpOnly cookie would need
// the server itself to set it (on login/OIDC callback/pairing claim)
// and the auth middleware to accept a cookie alongside the existing
// Authorization header, which is a real backend change, not a
// client-only one. localStorage is readable by any script that manages
// to run on this page (XSS), same exposure as almost every SPA's
// client-side session handling; this project has no third-party script
// inclusion and a narrow, reviewed dependency set, which is the
// mitigation accepted here instead of cookie-based storage.
const STORAGE_KEY = "finanfa-auth-token";

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY); // NOSONAR — see the file-level comment above: localStorage accepted over an HttpOnly cookie for this first version.
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(STORAGE_KEY, token); // NOSONAR — see the file-level comment above.
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // best-effort, same as SettingsModal's theme storage — a private
    // window or blocked storage just means the token doesn't persist
    // across reloads, not a reason to fail the caller.
  }
}

/** Plain fetch, but with Authorization: Bearer <token> attached when one is stored. Every other call in this app stays a plain fetch, since most deployments run with Gateway auth off and don't need one. */
export function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  if (!token) return fetch(input, init);
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

/**
 * Call once at app startup. OIDC's callback redirects to
 * `/#token=...&user=...` — a URL fragment, never sent to the server, so
 * it can't leak via logs or a Referer header — but nothing in this app
 * picked it up until now. Stores it and strips it from the URL so it
 * doesn't linger in browser history.
 */
export function consumeTokenFromUrlHash(): void {
  if (!location.hash.startsWith("#token=")) return;
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get("token");
  if (token) setAuthToken(token);
  history.replaceState(null, "", location.pathname + location.search);
}
