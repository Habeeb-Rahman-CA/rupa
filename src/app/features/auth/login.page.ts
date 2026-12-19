import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { LucideAngularModule } from 'lucide-angular';

import { AuthService } from '@core/platform/auth.service';
import { TextFieldComponent } from '@shared/forms/text-field.component';
import { AppSpinnerComponent } from '@shared/ui/app-spinner.component';
import { AuthShellComponent } from '@shared/ui/auth-shell.component';
import { openContactDialog } from '../legal/contact-sheet.component';
import { ToastService } from '@core/ui/toast.service';
import { withSubmit } from '@shared/utils/with-submit';

type Mode = 'login' | 'signup';

@Component({
  selector: 'app-login-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    AppSpinnerComponent,
    AuthShellComponent,
    LucideAngularModule,
    TextFieldComponent,
  ],
  template: `
    <app-auth-shell [title]="heroTitle()" [subtitle]="heroSubtitle()">
      <!-- Mode toggle -->
      <div class="mode-toggle">
        <button type="button" [class.active]="mode() === 'login'" (click)="setMode('login')">
          Log in
        </button>
        <button type="button" [class.active]="mode() === 'signup'" (click)="setMode('signup')">
          Sign up
        </button>
      </div>

      <form (ngSubmit)="submit()">
        @if (mode() === 'signup') {
          <app-text-field
            label="Name"
            placeholder="What should we call you?"
            autocomplete="name"
            [maxlength]="60"
            [value]="name()"
            (valueChange)="name.set($any($event) ?? '')"
            leadIcon="circle-user"
          />
        }

        <app-text-field
          label="Email"
          placeholder="you@example.com"
          type="email"
          autocomplete="email"
          [value]="email()"
          (valueChange)="email.set($any($event) ?? '')"
          leadIcon="mail"
          [invalid]="showEmailError()"
        />

        <app-text-field
          label="Password"
          [placeholder]="mode() === 'signup' ? 'At least 6 characters' : 'Enter your password'"
          [type]="showPassword() ? 'text' : 'password'"
          [autocomplete]="mode() === 'signup' ? 'new-password' : 'current-password'"
          [value]="password()"
          (valueChange)="password.set($any($event) ?? '')"
          (enter)="submit()"
          leadIcon="lock"
          [invalid]="showPasswordError()"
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

        <div class="forgot-row">
          <button
            type="button"
            class="forgot-link"
            (click)="forgotPassword()"
            [disabled]="sendingReset()"
          >
            {{ sendingReset() ? 'Sending…' : 'Forgot password?' }}
          </button>
        </div>

        @if (errorMessage()) {
          <div class="error" role="alert" aria-live="polite">{{ errorMessage() }}</div>
        }
        @if (infoMessage()) {
          <div class="info" role="status">{{ infoMessage() }}</div>
        }

        <button type="submit" class="submit" [disabled]="!canSubmit() || submitting()">
          @if (submitting()) {
            <div class="submit-loading">
              <app-spinner size="block" />
              <span>{{ mode() === 'login' ? 'Logging in…' : 'Signing up…' }}</span>
            </div>
          } @else {
            <span>{{ mode() === 'login' ? 'Log in' : 'Sign up' }}</span>
          }
        </button>

        <p class="terms-notice">
          By {{ mode() === 'login' ? 'logging in' : 'signing up' }}, you agree to our
          <a routerLink="/terms" class="terms-link">Terms of Service</a>.
        </p>

        <div class="contact-row">
          <button type="button" class="contact-btn" (click)="openContact()">
            <lucide-icon name="mail" />
            <span>Contact us</span>
          </button>
        </div>

        <p class="built-by">built by <strong>bilet</strong></p>
      </form>
    </app-auth-shell>
  `,
  styles: [
    `
      /* ---------- Mode toggle --------------------------------------- */
      .mode-toggle {
        display: flex;
        gap: 4px;
        background: var(--app-input-bg);
        border-radius: 999px;
        padding: 4px;
        margin-bottom: 20px;
      }
      .mode-toggle button {
        flex: 1;
        padding: 10px 16px;
        border: 0;
        background: transparent;
        color: var(--app-ink-muted);
        font-family: inherit;
        font-size: 14px;
        font-weight: 600;
        letter-spacing: -0.005em;
        border-radius: 999px;
        cursor: pointer;
        transition:
          background 0.15s ease,
          color 0.15s ease;
      }
      .mode-toggle button.active {
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        box-shadow: var(--app-shadow-sm);
      }

      /* ---------- Forgot + hint + info ------------------------------ */
      .forgot-row {
        display: flex;
        justify-content: flex-end;
        margin-top: -4px;
      }
      .forgot-link {
        border: 0;
        background: transparent;
        color: var(--app-ink-muted);
        font-family: inherit;
        font-size: 13px;
        font-weight: 500;
        letter-spacing: -0.005em;
        cursor: pointer;
        padding: 4px 6px;
        border-radius: 8px;

        &:hover {
          color: var(--app-ink);
        }
        &:disabled {
          cursor: default;
          opacity: 0.6;
        }
      }
      .signup-hint {
        margin: -4px 0 0;
        font-size: 12px;
        color: var(--app-ink-muted);
        line-height: 1.5;
      }
      .info {
        color: var(--app-positive);
        background: var(--app-positive-soft);
        padding: 10px 14px;
        border-radius: 12px;
        font-size: 13px;
      }

      .terms-notice {
        margin: 16px 4px 0;
        font-size: 12px;
        color: var(--app-ink-muted);
        text-align: center;
        line-height: 1.5;
      }
      .terms-link {
        color: var(--app-ink);
        font-weight: 600;
        text-decoration: underline;
        text-underline-offset: 3px;
      }
      .terms-link:hover {
        color: var(--app-accent);
      }

      .contact-row {
        display: flex;
        justify-content: center;
        margin-top: 10px;
      }
      .contact-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 8px 14px;
        border: 1px solid var(--app-hairline);
        border-radius: 999px;
        background: transparent;
        color: var(--app-ink-muted);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition:
          background 0.12s ease,
          color 0.12s ease,
          border-color 0.12s ease;

        lucide-icon {
          width: 14px;
          height: 14px;
        }

        &:hover {
          color: var(--app-ink);
          background: var(--app-input-bg);
          border-color: rgba(15, 17, 20, 0.14);
        }
      }

      .built-by {
        margin: 16px 0 0;
        text-align: center;
        font-size: 11px;
        color: var(--app-ink-subtle);
        letter-spacing: 0.04em;

        strong {
          color: var(--app-ink);
          font-weight: 700;
        }
      }
    `,
  ],
})
export class LoginPage implements OnInit {
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly bottomSheet = inject(MatBottomSheet);

  readonly mode = signal<Mode>('login');
  readonly submitting = signal(false);
  readonly sendingReset = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly infoMessage = signal<string | null>(null);
  readonly showPassword = signal(false);

  readonly name = signal('');
  readonly email = signal('');
  readonly password = signal('');
  readonly touched = signal(false);

  readonly heroTitle = computed(() =>
    this.mode() === 'login' ? 'Welcome back' : 'Create your account',
  );
  readonly heroSubtitle = computed(() =>
    this.mode() === 'login'
      ? 'Your money, made simple. Sign in to pick up right where you left off.'
      : 'A minute to set up, a lifetime of clean books. Let’s get you started.',
  );

  readonly canSubmit = computed(() => {
    const em = this.email().trim();
    const pw = this.password();
    if (!isEmail(em)) return false;
    if (pw.length < 6) return false;
    return true;
  });

  ngOnInit(): void {
    // Arriving from a completed password reset (`/login?reset=1`) — say so
    // once, right on the form: the new password is ready to be used here.
    if (this.route.snapshot.queryParams['reset']) {
      this.infoMessage.set('Password changed — log in with your new password.');
    }
  }

  setMode(next: Mode): void {
    if (this.mode() === next) return;
    this.mode.set(next);
    this.errorMessage.set(null);
    this.infoMessage.set(null);
    this.touched.set(false);
  }

  showEmailError(): boolean {
    return this.touched() && !isEmail(this.email().trim());
  }
  showPasswordError(): boolean {
    return this.touched() && this.password().length < 6;
  }

  async submit(): Promise<void> {
    this.touched.set(true);
    this.errorMessage.set(null);
    this.infoMessage.set(null);
    if (!this.canSubmit()) return;

    await withSubmit(this.submitting, async () => {
      const em = this.email().trim();
      const pw = this.password();
      const nm = this.name().trim();

      if (this.mode() === 'signup') {
        const { data, error } = await this.auth.signUp(em, pw, nm || undefined);
        if (error) {
          this.errorMessage.set(error.message);
          return;
        }
        if (data.session) {
          this.router.navigateByUrl(this.getRedirectUrl());
        } else {
          this.infoMessage.set(
            'Almost there — check your email for a confirmation link, then log in.',
          );
          this.setMode('login');
        }
        return;
      }

      const { error } = await this.auth.signInWithPassword(em, pw);
      if (error) {
        this.errorMessage.set(error.message);
        return;
      }
      this.router.navigateByUrl(this.getRedirectUrl());
    });
  }

  private getRedirectUrl(): string {
    const returnUrl = this.route.snapshot.queryParams['returnUrl'];
    if (!returnUrl || typeof returnUrl !== 'string') return '/dashboard';

    // Only relative paths (no protocol, no host) — block external redirects.
    if (!/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(returnUrl)) return '/dashboard';

    const ALLOWED_ROUTES = new Set([
      '/dashboard',
      '/transactions',
      '/debts',
      '/money-held',
      '/bank-accounts',
      '/transfers',
      '/wallets',
      '/subscriptions',
      '/budgets',
      '/interest',
      '/categories',
      '/people',
      '/settings',
      '/reports',
      '/ai-assistant',
      '/lock',
      '/terms',
    ]);

    return ALLOWED_ROUTES.has(returnUrl) ? returnUrl : '/dashboard';
  }

  openContact(): void {
    openContactDialog(this.bottomSheet);
  }

  /** One reset request per email per minute, enforced client-side. */
  private readonly RESET_RATE_LIMIT_MS = 60_000;

  async forgotPassword(): Promise<void> {
    const em = this.email().trim();
    if (!isEmail(em)) {
      this.touched.set(true);
      this.toast.warn('Type your email above first, then tap "Forgot password".');
      return;
    }

    const now = Date.now();
    const lastKey = `rupa:reset:${em.toLowerCase()}`;
    let lastAttempt = 0;
    if (typeof localStorage !== 'undefined') {
      lastAttempt = Number(localStorage.getItem(lastKey) ?? '0');
    }
    const remainingMs = this.RESET_RATE_LIMIT_MS - (now - lastAttempt);
    if (remainingMs > 0) {
      this.toast.warn(
        `Please wait ${Math.ceil(remainingMs / 1000)}s before requesting another reset link.`,
      );
      return;
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(lastKey, String(now));
      } catch {}
    }

    this.sendingReset.set(true);
    const { error } = await this.auth.sendPasswordReset(em);
    this.sendingReset.set(false);
    if (error) {
      console.error('auth: password reset failed', error);
    }
    this.toast.warn('If an account exists, a reset link has been sent.');
  }
}

function isEmail(v: string): boolean {
  // Enforces valid username chars, domain name, and at least 2-char TLD without spaces or invalid symbols
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v.trim());
}
