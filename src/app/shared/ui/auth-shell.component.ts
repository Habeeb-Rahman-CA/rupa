import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Shared layout shell for auth pages (Login / Sign up / Reset password):
 * dark radial hero with brand logo + title/subtitle, overlapping surface card,
 * and shared form/submit/eye/error styling.
 */
@Component({
  selector: 'app-auth-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-page">
      <section class="auth-hero">
        <div class="auth-hero-inner">
          <img class="brand-logo" src="rupa-logo-light.png" alt="rūpa" width="88" height="34" />
          <h1>{{ title() }}</h1>
          <p>{{ subtitle() }}</p>
        </div>
      </section>

      <section class="auth-card">
        <ng-content />
      </section>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 100%;
      }
      .auth-page {
        min-height: 100vh;
        min-height: 100dvh;
        display: flex;
        flex-direction: column;
        background: var(--app-canvas);
      }
      .auth-hero {
        background: radial-gradient(120% 100% at 0% 0%, #2a2d35 0%, #14161b 55%, #0b0d10 100%);
        color: #fff;
        padding: calc(56px + env(safe-area-inset-top)) 24px 96px;
        position: relative;
      }
      .auth-hero-inner {
        max-width: 480px;
        margin: 0 auto;
      }
      .brand-logo {
        display: block;
        height: 48px;
        width: auto;
        margin-bottom: 20px;
        opacity: 0.95;
      }
      .auth-hero h1 {
        margin: 0 0 10px;
        font-size: 32px;
        font-weight: 700;
        letter-spacing: -0.01em;
        line-height: 1.1;
      }
      .auth-hero p {
        margin: 0;
        font-size: 14px;
        opacity: 0.85;
        max-width: 420px;
        line-height: 1.5;
      }
      .auth-card {
        flex: 1;
        background: var(--app-surface);
        margin-top: -56px;
        border-top-left-radius: 28px;
        border-top-right-radius: 28px;
        padding: 24px 24px 32px;
        box-shadow: 0 -8px 24px rgba(15, 17, 20, 0.04);
        max-width: 480px;
        width: 100%;
        margin-left: auto;
        margin-right: auto;
        z-index: 1;
      }
      .auth-card ::ng-deep form {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .auth-card ::ng-deep .eye {
        border: 0;
        background: transparent;
        color: var(--app-ink-muted);
        cursor: pointer;
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        border-radius: 999px;
      }
      .auth-card ::ng-deep .eye lucide-icon {
        width: 20px;
        height: 20px;
      }
      .auth-card ::ng-deep .eye:hover {
        color: var(--app-ink);
      }
      .auth-card ::ng-deep .error {
        color: var(--app-negative);
        background: var(--app-negative-soft);
        padding: 10px 14px;
        border-radius: 12px;
        font-size: 13px;
      }
      .auth-card ::ng-deep .submit {
        height: 54px;
        border: 0;
        border-radius: 999px;
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        font-family: inherit;
        font-size: 15px;
        font-weight: 600;
        letter-spacing: -0.005em;
        cursor: pointer;
        margin-top: 4px;
        display: grid;
        place-items: center;
        transition:
          transform 0.1s ease,
          opacity 0.15s ease;
      }
      .auth-card ::ng-deep .submit:hover:not(:disabled) {
        opacity: 0.94;
      }
      .auth-card ::ng-deep .submit:active:not(:disabled) {
        transform: scale(0.99);
      }
      .auth-card ::ng-deep .submit:disabled {
        opacity: 0.55;
        cursor: default;
      }
      .auth-card ::ng-deep .submit-loading {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        color: var(--mat-sys-on-primary);
      }
    `,
  ],
})
export class AuthShellComponent {
  readonly title = input.required<string>();
  readonly subtitle = input.required<string>();
}
