import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

/** 401/400 response bodies that a *fresh* access token can fix: Supabase
 *  rejected the current JWT before running the request — either because
 *  the token's `iat` claim sits ahead of the server clock ("JWT issued at
 *  future", i.e. clock skew) or because it expired while the tab stayed
 *  open ("JWT expired"). Anything else (network, RLS, bad query) must
 *  pass through untouched. */
const REFRESHABLE_TOKEN_ERROR = /jwt expired|issued at future/i;

/** GoTrue endpoints are excluded from refresh-and-retry: refreshing the
 *  session is itself a GoTrue call, so retrying there could recurse. */
const IS_AUTH_ENDPOINT = /\/auth\/v1\//;

/** The URL a fetch was called with — Request, string and URL all allowed. */
function requestUrl(input: RequestInfo | URL): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
}

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  /** Registered by AuthService (which injects this service — the dependency
   *  can't run the other way without a cycle). Returns the new access token
   *  on success, null when the session couldn't be refreshed: a transient
   *  failure keeps the session intact, an invalid/expired refresh token
   *  signs the user out (auto-logout policy lives in AuthService). */
  private refreshHandler: (() => Promise<string | null>) | null = null;

  /** One shared refresh for every request that 401s at the same moment —
   *  a page load fires a dozen queries in parallel and they must rotate the
   *  refresh token once, not a dozen times (rotation invalidates the
   *  previous refresh token). */
  private inflightRefresh: Promise<string | null> | null = null;

  readonly client: SupabaseClient = createClient(
    environment.supabase.url,
    environment.supabase.anonKey,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: typeof window !== 'undefined' ? window.localStorage : undefined,
        storageKey: 'rupa-auth',
        flowType: 'pkce',
      },
      // Every Supabase request (PostgREST, GoTrue, storage, realtime HTTP)
      // funnels through guardedFetch, so a fixable token rejection is
      // refreshed and replayed once instead of surfacing as a console error
      // in each data service.
      global: {
        fetch: (input: RequestInfo | URL, init?: RequestInit) => this.guardedFetch(input, init),
      },
    },
  );

  /** Wire in the refresh behaviour owned by AuthService. */
  registerRefreshHandler(handler: () => Promise<string | null>): void {
    this.refreshHandler = handler;
  }

  /**
   * Fetch wrapper around every Supabase call. When the server rejects the
   * current access token with an error a new token can fix (clock-skew
   * "issued at future", plain "JWT expired"), refresh the session once and
   * replay the request with the new credential. If the refresh token itself
   * is expired/invalid the handler signs the user out. Every other response
   * — success, network failure, ordinary 4xx/5xx — is returned as-is.
   */
  private async guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = requestUrl(input);
    const response = await globalThis.fetch(input, init);

    const handler = this.refreshHandler;
    if (
      (response.status !== 401 && response.status !== 400) ||
      !handler ||
      IS_AUTH_ENDPOINT.test(url)
    ) {
      return response;
    }

    // Read the rejection reason through a clone — the caller's body stream
    // must stay intact for whoever ends up handling this response.
    const body = await response
      .clone()
      .text()
      .catch(() => '');
    if (!REFRESHABLE_TOKEN_ERROR.test(body)) return response;

    let token: string | null = null;
    try {
      this.inflightRefresh ??= handler().finally(() => {
        this.inflightRefresh = null;
      });
      token = await this.inflightRefresh;
    } catch {
      token = null;
    }
    // No new token: refresh failed (transient error keeps the session, an
    // invalid refresh token already signed out) — surface the original 401.
    if (!token) return response;

    // fetchWithAuth attached the *old* token before this wrapper ran, so the
    // replay has to swap in the fresh one itself.
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    try {
      return await globalThis.fetch(input, { ...init, headers });
    } catch {
      // Replay not sendable (e.g. a one-shot stream body) — the original
      // 401 still describes what happened, so hand that back.
      return response;
    }
  }
}
