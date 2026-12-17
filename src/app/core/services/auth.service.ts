import { Injectable, computed, effect, inject, signal, DestroyRef } from '@angular/core';
import { Router } from '@angular/router';
import { Session, User } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import { SupabaseService } from './supabase.service';
import { STORAGE_PREFIX, USER_KEYS } from '../config/storage-keys';

/** Max consecutive clock-skew failures before giving up and asking the
 *  user to correct their device clock. */
const MAX_CLOCK_SKEW_RETRIES = 3;

/** Public routes where a dying session needs no redirect — those pages
 *  own their navigation (login/reset/terms), so the auto-logout redirect
 *  must not stomp them. */
const PUBLIC_AUTH_PATHS = ['/login', '/reset-password', '/terms'];

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly supabase = inject(SupabaseService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _session = signal<Session | null>(null);
  private readonly _ready = signal(false);
  private readonly _onSignOutCallbacks = signal<(() => void)[]>([]);

  /** Consecutive clock-skew refresh failures. Reset on any successful
   *  refresh or non-skew error; once it reaches MAX_CLOCK_SKEW_RETRIES the
   *  client stops retrying and tells the user to fix their device clock. */
  private readonly _clockSkewConsecutive = signal(0);
  readonly clockSkewConsecutive = this._clockSkewConsecutive.asReadonly();

  /** True when clock skew has been detected persistently enough that the
   *  client has stopped retrying. The UI can show an actionable warning. */
  readonly clockSkewPersistent = computed(
    () => this._clockSkewConsecutive() >= MAX_CLOCK_SKEW_RETRIES,
  );

  readonly session = this._session.asReadonly();
  readonly user = computed<User | null>(() => this._session()?.user ?? null);
  readonly isAuthenticated = computed(() => this.user() !== null);
  readonly ready = this._ready.asReadonly();

  /** Resolves once the initial session has been read from persistent storage. */
  readonly whenReady: Promise<void>;

  constructor() {
    // The Supabase fetch wrapper calls back when the server rejects a
    // token a fresh one can fix (clock skew "issued at future", expired
    // JWT) — refresh here, and sign out if the refresh token itself is
    // dead. Optional call: tests inject bare { client } doubles.
    this.supabase.registerRefreshHandler?.(() => this.refreshIfPossible());

    this.whenReady = this.restoreSessionWithRetry();

    // Keep the signal in sync as tokens refresh / user signs in or out.
    const { data: sub } = this.supabase.client.auth.onAuthStateChange((event, session) => {
      this._session.set(session);
      if (event === 'SIGNED_OUT' || (!session && event !== 'INITIAL_SESSION')) {
        this._session.set(null);
      }
    });
    this.destroyRef.onDestroy(() => sub.subscription.unsubscribe());

    // ---- PWA session hardening ------------------------------------------
    // When the app comes back to foreground (user opens the PWA after it
    // was backgrounded for hours/days), proactively refresh the session so
    // an expired access token doesn't cause a silent redirect to /login.
    if (typeof document !== 'undefined') {
      const onVisible = (): void => {
        if (document.visibilityState === 'visible' && this._session()) {
          void this.refreshIfPossible();
        }
      };
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('focus', onVisible);
      this.destroyRef.onDestroy(() => {
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('focus', onVisible);
      });
    }

    // ---- Auto-logout redirect -------------------------------------------
    // When an active session dies (refresh token expired/revoked, remote
    // sign-out, clock-skew refresh failures), go to /login straight away:
    // signOut() clears every data signal, and without this the user would
    // be left staring at an empty dashboard until the next navigation
    // trips the guard. A fresh boot is excluded — there is no previous
    // session to transition from, and authGuard owns unauthenticated boots.
    let wasAuthenticated = this.isAuthenticated();
    effect(() => {
      const authenticated = this.isAuthenticated();
      if (authenticated) {
        wasAuthenticated = true;
        return;
      }
      if (!wasAuthenticated) return;
      wasAuthenticated = false;

      // Current path, query/hash stripped: the login page validates a
      // plain path in returnUrl. Public pages navigate on their own.
      const current = (this.router.url || '/').split('?')[0].split('#')[0];
      if (PUBLIC_AUTH_PATHS.some((p) => current === p || current.startsWith(`${p}/`))) return;

      const target =
        current && current !== '/'
          ? `/login?returnUrl=${encodeURIComponent(current)}`
          : '/login';
      void this.router.navigateByUrl(target, { replaceUrl: true });
    });
  }

  /** Restore the initial session from persistent storage. Invalid refresh
   *  tokens fail fast and sign out immediately — there is no point retrying
   *  credentials that will never become valid. Only transient network/server
   *  errors keep the session intact. */
  private async restoreSessionWithRetry(): Promise<void> {
    try {
      const { data, error } = await this.supabase.client.auth.getSession();
      if (error) {
        if (this.isInvalidRefreshTokenError(error)) {
          console.warn('Session restore failed with invalid token, logging out:', error.message);
          await this.signOut();
          return;
        }
        // Transient / network / server error — keep existing session intact.
        console.warn('Transient session restore error, keeping session intact:', error.message);
        return;
      }
      if (data?.session) {
        this._session.set(data.session);
      }
    } finally {
      this._ready.set(true);
    }
  }

  /**
   * True when a Supabase error is an explicit invalid / revoked / expired
   * refresh-token rejection (400/401 with matching message tokens), not a
   * transient network or server failure.
   */
  private isInvalidRefreshTokenError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const status = (error as { status?: number }).status;
    const message = String((error as { message?: string }).message ?? '').toLowerCase();
    return (
      (status === 400 || status === 401) &&
      (message.includes('invalid') ||
        message.includes('grant') ||
        message.includes('revoked') ||
        message.includes('not found') ||
        message.includes('expired'))
    );
  }

  /**
   * True when a Supabase 401 is caused by client clock skew: the JWT's `iat`
   * claim is in the future relative to Supabase's server clock. A fresh access
   * token (obtained via refreshSession) will have a correct `iat` and should
   * be accepted.
   */
  isClockSkewError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const status = (error as { status?: number }).status;
    const message = String((error as { message?: string }).message ?? '').toLowerCase();
    return (status === 401 || status === 400) && message.includes('issued at future');
  }

  /**
   * If `error` is a clock-skew 401, refresh the session to obtain a new access
   * token with a correct `iat`, then return true so the caller can retry.
   * Returns false for non-clock-skew errors (caller should handle normally),
   * and also when the refresh itself fails — replaying the request with the
   * same dead token would only fail again.
   *
   * Consecutive skew failures are counted; after MAX_CLOCK_SKEW_RETRIES the
   * client stops retrying and clockSkewPersistent() becomes true so the UI
   * can warn the user to fix their device clock. Any successful refresh
   * clears the streak.
   */
  async refreshOnClockSkew(error: unknown): Promise<boolean> {
    if (!this.isClockSkewError(error)) return false;
    const currentSession = this._session();
    if (!currentSession) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

    // Already given up on this skew — stop retrying.
    if (this.clockSkewPersistent()) return false;

    const token = await this.refreshIfPossible();
    if (token) return true;
    this._clockSkewConsecutive.update((n) => n + 1);
    return false;
  }

  /**
   * Ask Supabase to refresh the access token using the persisted refresh
   * token, returning the new access token on success (null otherwise).
   * If the refresh token itself has expired or is invalid (HTTP 400/401),
   * sign out cleanly so the user can log in again. Transient mobile network
   * disconnects leave the existing session 100% intact.
   */
  async refreshIfPossible(): Promise<string | null> {
    const currentSession = this._session();
    if (!currentSession) return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

    try {
      const { data, error } = await this.supabase.client.auth.refreshSession();
      if (error) {
        if (this.isInvalidRefreshTokenError(error)) {
          // Invalid refresh token fails fast — retrying invalid credentials
          // never makes them valid. Sign out immediately so the user can log
          // in again.
          console.warn(
            'Session refresh failed with invalid refresh token, logging out:',
            error.message,
          );
          await this.signOut();
          return null;
        }
        // Any network, DNS, timeout, or server error leaves existing session intact
        console.warn('Transient session refresh issue, keeping session intact:', error.message);
        return null;
      } else if (data?.session) {
        this._session.set(data.session);
        // A working refresh means the clocks agree again — the skew streak
        // starts over.
        this._clockSkewConsecutive.set(0);
        return data.session.access_token;
      }
      return null;
    } catch (err: unknown) {
      console.warn('Transient session refresh network error, keeping session intact:', err);
      return null;
    }
  }

  signInWithPassword(email: string, password: string) {
    return this.supabase.client.auth
      .signInWithPassword({ email, password })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        const lower = message.toLowerCase();
        if (
          lower.includes('too many') ||
          lower.includes('rate limit') ||
          lower.includes('locked') ||
          lower.includes('attempts') ||
          lower.includes('try again later')
        ) {
          throw new Error(
            'Too many failed login attempts. Please try again later or reset your password.',
          );
        }
        throw err;
      });
  }

  signUp(email: string, password: string, name?: string) {
    return this.supabase.client.auth.signUp({
      email,
      password,
      options: {
        data: name ? { name } : undefined,
        emailRedirectTo: `${environment.appUrl}/login`,
      },
    });
  }

  async signOut(): Promise<void> {
    const userId = this._session()?.user?.id;
    try {
      await this.supabase.client.auth.signOut();
    } catch {
      // Ignore network errors on signout — still proceed to clear local state.
    }
    this._session.set(null);
    this.clearUserLocalStorage(userId);
    // Clear all data service signals immediately so no stale financial
    // data remains in memory after sign-out.
    for (const cb of this._onSignOutCallbacks()) {
      try {
        cb();
      } catch {
        // Ignore individual service clear failures
      }
    }
  }

  /** Register a callback to run when the user signs out. Used by data
   *  services to clear their in-memory signals immediately. */
  registerOnSignOut(callback: () => void): void {
    this._onSignOutCallbacks.update((cbs) => [...cbs, callback]);
  }

  private clearUserLocalStorage(userId: string | null | undefined): void {
    if (!userId || typeof localStorage === 'undefined') return;
    const prefix = `${STORAGE_PREFIX}:${userId}:`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Ignore individual removal failures
      }
    }
  }

  sendPasswordReset(email: string) {
    return this.supabase.client.auth.resetPasswordForEmail(email, {
      redirectTo: `${environment.appUrl}/reset-password`,
    });
  }

  /**
   * Sets a new password for the signed-in user — the write the reset-link
   * page performs once the recovery session is established. The session
   * stays valid afterwards, so the user is logged in straight away.
   */
  async updatePassword(password: string): Promise<{ error: unknown }> {
    try {
      const { error } = await this.supabase.client.auth.updateUser({ password });
      return { error };
    } catch (err) {
      return { error: err };
    }
  }

  /**
   * Update the signed-in user's profile: display name (stored in user_metadata.name)
   * and an avatar colour hint (stored in user_metadata.avatar_color).
   */
  async updateProfile(params: {
    displayName: string;
    avatarColor: string;
  }): Promise<{ error: unknown }> {
    const displayName = params.displayName.trim();
    if (!displayName) {
      return { error: new Error('Display name is required.') };
    }
    if (displayName.length > 60) {
      return { error: new Error('Display name is too long (max 60 characters).') };
    }
    const avatarColor = params.avatarColor.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(avatarColor)) {
      return { error: new Error('Invalid avatar colour.') };
    }

    const { error } = await this.supabase.client.auth.updateUser({
      data: {
        name: displayName,
        avatar_color: avatarColor,
      },
    });
    return { error };
  }
}
