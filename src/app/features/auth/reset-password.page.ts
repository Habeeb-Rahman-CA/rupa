import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';

import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LucideAngularModule } from 'lucide-angular';

import { AuthService } from '@core/platform/auth.service';
import { TextFieldComponent } from '@shared/forms/text-field.component';
import { AppSpinnerComponent } from '@shared/ui/app-spinner.component';
import { AuthShellComponent } from '@shared/ui/auth-shell.component';
import { withSubmit } from '@shared/utils/with-submit';

/**
 * Landing page for the password-reset email link.
 *
 * The link arrives as `/reset-password?code=…` (PKCE): the Supabase client
 * exchanges the code during bootstrap, establishing a recovery session — this
 * page then shows WHICH email is being reset and collects the new password.
 * On success the recovery session is dropped and the user is taken to the
 * login form to sign in with the new password (the reset URL is replaced in
 * history so Back never returns to it).
 *
 * No route guards on purpose: an expired link (or one opened in a different
 * browser, where the PKCE verifier does not exist) must render the clear
 * "invalid link" state instead of bouncing to the login page.
 */
@Component({
  selector: 'app-reset-password-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatProgressSpinnerModule,
    LucideAngularModule,
    TextFieldComponent,
    AppSpinnerComponent,
    AuthShellComponent,
  ],
  template: `
    <app-auth-shell
      title="Reset your password"
      subtitle="Choose a new password for your rūpa account."
    >
      @if (loading()) {
        <div class="state" role="status">
          <mat-spinner diameter="28" class="state-spinner" />
          <p>Checking your reset link…</p>
        </div>
      } @else if (!email()) {
        <div class="state" role="alert">
          <lucide-icon name="alert-circle" class="state-icon error-icon" />
          <h2>This reset link is invalid or has expired</h2>
          <p>
            Reset links can only be used once and expire after a while. Request a fresh one from the
            log-in page — it will arrive in a moment.
          </p>
          <button type="button" class="submit" (click)="goToLogin()">Back to log in</button>
        </div>
      } @else if (done()) {
        <div class="state" role="status">
          <lucide-icon name="check-circle" class="state-icon success-icon" />
          <h2>Your password has been changed</h2>
          <p>
            You’re all set, <strong>{{ email() }}</strong> — log in again with your new password to
            continue.
          </p>
          <button type="button" class="submit" (click)="finishToLogin()">Log in</button>
        </div>
      } @else {
        <div class="account-row">
          <span class="account-label">Changing password for</span>
          <strong class="account-email">{{ email() }}</strong>
        </div>

        <form novalidate>
          <app-text-field
            label="New password"
            placeholder="At least 6 characters"
            [type]="showPassword() ? 'text' : 'password'"
            autocomplete="new-password"
            [value]="password()"
            (valueChange)="password.set($any($event) ?? '')"
            (enter)="submit()"
            leadIcon="lock"
            [invalid]="showPasswordError()"
            [error]="showPasswordError() ? 'Use at least 6 characters.' : ''"
          >
            <button
              suffix
              type="button"
              class="eye"
              (click)="showPassword.set(!showPassword())"
              [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
            >
              <lucide-icon [name]="showPassword() ? 'eye-off' : 'eye'" />
            </button>
          </app-text-field>

          <app-text-field
            label="Confirm password"
            placeholder="Type the password again"
            [type]="showConfirm() ? 'text' : 'password'"
            autocomplete="new-password"
            [value]="confirm()"
            (valueChange)="confirm.set($any($event) ?? '')"
            (enter)="submit()"
            leadIcon="lock"
            [invalid]="showConfirmError()"
            [error]="showConfirmError() ? 'Passwords don’t match.' : ''"
          >
            <button
              suffix
              type="button"
              class="eye"
              (click)="showConfirm.set(!showConfirm())"
              [attr.aria-label]="showConfirm() ? 'Hide password' : 'Show password'"
            >
              <lucide-icon [name]="showConfirm() ? 'eye-off' : 'eye'" />
            </button>
          </app-text-field>

          @if (errorMessage()) {
            <div class="error" role="alert" aria-live="polite">{{ errorMessage() }}</div>
          }

          <button
            type="button"
            class="submit"
            [disabled]="!canSubmit() || submitting()"
            (click)="submit()"
          >
            @if (submitting()) {
              <div class="submit-loading">
                <app-spinner size="block" />
                <span>Resetting…</span>
              </div>
            } @else {
              <span>Reset password</span>
            }
          </button>
        </form>
      }
    </app-auth-shell>
  `,
  styles: [
    `
      /* ---------- Which account -------------------------------------- */
      .account-row {
        display: flex;
        flex-direction: column;
        gap: 2px;
        background: var(--app-input-bg);
        border-radius: 14px;
        padding: 12px 16px;
        margin-bottom: 18px;
      }
      .account-label {
        font-size: 12px;
        color: var(--app-ink-muted);
      }
      .account-email {
        font-size: 15px;
        font-weight: 600;
        color: var(--app-ink);
        word-break: break-all;
      }

      /* ---------- States (loading / invalid / done) ------------------- */
      .state {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 12px;
        padding: 28px 8px 16px;
      }
      .state p {
        margin: 0;
        font-size: 14px;
        color: var(--app-ink-muted);
        line-height: 1.6;
        max-width: 340px;
      }
      .state h2 {
        margin: 0;
        font-size: 18px;
        font-weight: 700;
        color: var(--app-ink);
        letter-spacing: -0.01em;
      }
      .state .submit {
        width: 100%;
        margin-top: 8px;
      }
      .state-icon {
        width: 44px;
        height: 44px;
      }
      .error-icon {
        color: var(--app-negative);
      }
      .success-icon {
        color: var(--app-positive);
      }
      .state-spinner {
        --mdc-circular-progress-active-indicator-color: var(--app-ink) !important;
        circle {
          stroke: var(--app-ink) !important;
        }
      }
    `,
  ],
})
export class ResetPasswordPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly RESET_DONE_KEY = 'rupa:reset-done';

  /** True while the PKCE code exchange (via `auth.whenReady`) settles. */
  readonly loading = signal(true);
  /** The account the recovery session belongs to — null = dead link. */
  readonly email = signal<string | null>(null);
  readonly done = signal(false);
  readonly submitting = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly password = signal('');
  readonly confirm = signal('');
  readonly showPassword = signal(false);
  readonly showConfirm = signal(false);
  readonly touched = signal(false);

  readonly canSubmit = computed(
    () => this.password().length >= 6 && this.confirm() === this.password(),
  );

  private redirectTimer: ReturnType<typeof setTimeout> | null = null;

  async ngOnInit(): Promise<void> {
    // Covers the `?code=` exchange: getSession() awaits the client's
    // initialize promise, so the recovery session is settled by then.
    await this.auth.whenReady;

    // A fresh `?code=` link starts a new reset flow — ignore any stored
    // success state from a previous completed reset.
    const hasFreshCode =
      typeof window !== 'undefined' && new URL(window.location.href).searchParams.has('code');

    this.stripAuthParams();

    // On reload after a successful reset, restore the success state so the
    // user sees "password changed" instead of reverting to the form or an
    // "invalid link" screen.
    if (!hasFreshCode) {
      let stored: string | null = null;
      try {
        stored = sessionStorage.getItem(this.RESET_DONE_KEY);
      } catch {
        // Storage unavailable — ignore stored state.
      }
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed?.done && typeof parsed.email === 'string') {
            this.email.set(parsed.email);
            this.done.set(true);
            try {
              sessionStorage.removeItem(this.RESET_DONE_KEY);
            } catch {
              // Ignore removal failures.
            }
            this.loading.set(false);
            return;
          }
        } catch {
          // Malformed stored state — ignore and fall through.
        }
        try {
          sessionStorage.removeItem(this.RESET_DONE_KEY);
        } catch {
          // Ignore removal failures.
        }
      }
    }

    this.email.set(this.auth.user()?.email ?? null);
    this.loading.set(false);
  }

  showPasswordError(): boolean {
    return this.touched() && this.password().length < 6;
  }
  showConfirmError(): boolean {
    return this.touched() && this.confirm() !== this.password();
  }

  async submit(): Promise<void> {
    this.touched.set(true);
    this.errorMessage.set(null);
    if (!this.canSubmit() || this.done()) return;

    let ok = false;
    await withSubmit(this.submitting, async () => {
      const { error } = await this.auth.updatePassword(this.password());
      if (error) {
        console.error('auth: password reset failed', error);
        this.errorMessage.set(friendlyResetError(error));
        return;
      }
      ok = true;
      this.done.set(true);
      try {
        sessionStorage.setItem(
          this.RESET_DONE_KEY,
          JSON.stringify({ done: true, email: this.email() }),
        );
      } catch {
        // Storage unavailable — proceed to redirect anyway.
      }
    });
    if (ok) this.scheduleLoginRedirect();
  }

  /** Invalid link: plain trip back to the login form. */
  goToLogin(): void {
    try {
      sessionStorage.removeItem(this.RESET_DONE_KEY);
    } catch {
      // Ignore removal failures.
    }
    void this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  /**
   * Success path: drop the recovery session (so the app genuinely requires
   * the new password), then close this URL behind us — `replaceUrl` keeps
   * the reset page out of history — and land on the login form.
   */
  async finishToLogin(): Promise<void> {
    if (this.redirectTimer !== null) {
      clearTimeout(this.redirectTimer);
      this.redirectTimer = null;
    }
    try {
      sessionStorage.removeItem(this.RESET_DONE_KEY);
    } catch {
      // Ignore removal failures.
    }
    await this.auth.signOut(); // never rejects — clears session + local state
    void this.router.navigateByUrl('/login?reset=1', { replaceUrl: true });
  }

  /** The success message gets read, then the user is taken to log in. */
  private scheduleLoginRedirect(): void {
    if (this.redirectTimer !== null) return;
    this.redirectTimer = setTimeout(() => {
      this.redirectTimer = null;
      void this.finishToLogin();
    }, 2000);
    this.destroyRef.onDestroy(() => {
      if (this.redirectTimer !== null) clearTimeout(this.redirectTimer);
    });
  }

  /**
   * Removes leftover auth params (`code`, `sb_flow_id`, `error*`) after the
   * PKCE exchange — a failed exchange leaves them behind, and a refresh would
   * otherwise retry a code that is already consumed. Also clears the hash
   * fragment (Supabase appends `#error=...` for expired links).
   */
  private stripAuthParams(): void {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const hadSearch = url.searchParams.has('code') || url.searchParams.has('sb_flow_id');
    const hadError =
      url.searchParams.has('error') ||
      url.searchParams.has('error_code') ||
      url.searchParams.has('error_description');
    const hadHash =
      url.hash.includes('error') ||
      url.hash.includes('access_denied') ||
      url.hash.includes('otp_expired');
    if (!hadSearch && !hadError && !hadHash) return;
    url.searchParams.delete('code');
    url.searchParams.delete('sb_flow_id');
    url.searchParams.delete('error');
    url.searchParams.delete('error_code');
    url.searchParams.delete('error_description');
    if (hadHash) url.hash = '';
    window.history.replaceState(window.history.state, '', url.toString());
  }
}

/** Maps the recovery-session failures a user can hit to actionable copy. */
function friendlyResetError(error: unknown): string {
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : String(error ?? '');
  const status =
    error && typeof error === 'object' && 'status' in error
      ? Number((error as { status: unknown }).status)
      : NaN;

  const lower = message.toLowerCase();
  if (
    status === 401 ||
    lower.includes('jwt') ||
    lower.includes('expired') ||
    lower.includes('session') ||
    lower.includes('invalid refresh') ||
    lower.includes('not found')
  ) {
    return 'This reset link has expired. Go back and request a new one.';
  }
  if (lower.includes('password')) return message;
  return message || 'Could not reset the password. Please try again.';
}
