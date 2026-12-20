import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type CardSkeletonVariant = 'bank-card' | 'wallet' | 'subscription';

/**
 * Shared skeleton loader matching the exact geometry of Bank Cards, Wallet
 * Cards, and Subscription Pass Cards while initial data is fetching.
 */
@Component({
  selector: 'app-card-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sk-root" role="status" aria-live="polite" [attr.aria-label]="ariaLabel()">
      @if (showOverview()) {
        <div class="sk-overview app-card" aria-hidden="true">
          <div class="sk-ov-left">
            <span class="sk-box sk-ov-icon"></span>
            <div class="sk-ov-copy">
              <span class="sk-line sk-w-28 sk-h-10"></span>
              <span class="sk-line sk-w-44 sk-h-22"></span>
            </div>
          </div>
          <span class="sk-pill sk-w-18"></span>
        </div>
      }

      @if (variant() === 'bank-card') {
        <div class="sk-grid sk-bank-grid" aria-hidden="true">
          @for (item of items(); track item) {
            <div class="sk-bank-card app-card">
              <div class="sk-row">
                <div class="sk-inline">
                  <span class="sk-box sk-sq-22"></span>
                  <span class="sk-line sk-w-36 sk-h-14"></span>
                </div>
                <span class="sk-pill sk-w-18"></span>
              </div>

              <div class="sk-row sk-align-end">
                <div class="sk-col">
                  <span class="sk-line sk-w-16 sk-h-9"></span>
                  <span class="sk-line sk-w-44 sk-h-26"></span>
                </div>
                <span class="sk-line sk-w-18 sk-h-18"></span>
              </div>

              <div class="sk-row">
                <span class="sk-box sk-chip"></span>
                <span class="sk-line sk-w-48 sk-h-14"></span>
              </div>

              <div class="sk-row sk-align-end">
                <div class="sk-col">
                  <span class="sk-line sk-w-14 sk-h-8"></span>
                  <span class="sk-pill sk-w-16"></span>
                </div>
                <span class="sk-pill sk-w-18"></span>
              </div>
            </div>
          }
        </div>
      } @else if (variant() === 'wallet') {
        <div class="sk-wallet-list" aria-hidden="true">
          @for (item of items(); track item) {
            <div class="sk-wallet-wrap app-card">
              <div class="sk-wallet-face">
                <div class="sk-col sk-gap-8">
                  <span class="sk-line sk-w-30 sk-h-11"></span>
                  <span class="sk-line sk-w-48 sk-h-34"></span>
                </div>

                <div class="sk-divider"></div>

                <div class="sk-row">
                  <div class="sk-col sk-gap-6">
                    <span class="sk-line sk-w-36 sk-h-15"></span>
                    <span class="sk-line sk-w-28 sk-h-10"></span>
                  </div>
                  <span class="sk-pill sk-h-28 sk-w-22"></span>
                </div>
              </div>

              <div class="sk-wallet-actions">
                <span class="sk-pill sk-h-40 sk-full"></span>
                <span class="sk-pill sk-h-40 sk-full"></span>
              </div>
            </div>
          }
        </div>
      } @else {
        <div class="sk-grid sk-sub-grid" aria-hidden="true">
          @for (item of items(); track item) {
            <div class="sk-sub-card app-card">
              <div class="sk-row">
                <div class="sk-inline">
                  <span class="sk-box sk-sq-38"></span>
                  <div class="sk-col sk-gap-6">
                    <span class="sk-line sk-w-28 sk-h-9"></span>
                    <span class="sk-line sk-w-40 sk-h-15"></span>
                  </div>
                </div>
                <span class="sk-pill sk-w-18"></span>
              </div>

              <div class="sk-row">
                <span class="sk-line sk-w-36 sk-h-24"></span>
                <span class="sk-pill sk-w-24"></span>
              </div>

              <span class="sk-line sk-full sk-h-4"></span>

              <div class="sk-row">
                <span class="sk-pill sk-h-34 sk-w-24"></span>
                <div class="sk-inline">
                  <span class="sk-circle"></span>
                  <span class="sk-circle"></span>
                  <span class="sk-circle"></span>
                </div>
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      .sk-root {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      /* Base shimmer surface */
      .sk-line,
      .sk-box,
      .sk-pill,
      .sk-circle {
        display: block;
        background: linear-gradient(
          90deg,
          var(--app-input-bg) 25%,
          var(--app-bg-hover) 50%,
          var(--app-input-bg) 75%
        );
        background-size: 200% 100%;
        animation: sk-shimmer 1.35s ease-in-out infinite;
      }
      .sk-line {
        border-radius: 6px;
      }
      .sk-box {
        border-radius: 10px;
        flex: 0 0 auto;
      }
      .sk-pill {
        height: 22px;
        border-radius: 999px;
        flex: 0 0 auto;
      }
      .sk-circle {
        width: 34px;
        height: 34px;
        border-radius: 999px;
        flex: 0 0 auto;
      }

      /* Overview skeleton */
      .sk-overview {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 16px 18px;
      }
      .sk-ov-left {
        display: flex;
        align-items: center;
        gap: 12px;
        flex: 1;
        min-width: 0;
      }
      .sk-ov-icon {
        width: 42px;
        height: 42px;
        border-radius: 13px;
      }
      .sk-ov-copy {
        display: flex;
        flex-direction: column;
        gap: 7px;
        flex: 1;
        min-width: 0;
      }

      /* Shared layout helpers */
      .sk-grid {
        display: grid;
        gap: 14px;
        padding-bottom: 18px;
      }
      .sk-bank-grid {
        grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      }
      .sk-sub-grid {
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      }
      @media (max-width: 480px) {
        .sk-bank-grid,
        .sk-sub-grid {
          grid-template-columns: 1fr;
        }
      }
      .sk-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .sk-align-end {
        align-items: flex-end;
      }
      .sk-inline {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
      }
      .sk-col {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
        flex: 1;
      }
      .sk-gap-6 {
        gap: 6px;
      }
      .sk-gap-8 {
        gap: 8px;
      }

      /* Bank card skeleton */
      .sk-bank-card {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        aspect-ratio: 1.586 / 1;
        min-height: 205px;
        padding: 20px 22px;
        border-radius: 20px;
      }
      .sk-sq-22 {
        width: 22px;
        height: 22px;
        border-radius: 6px;
      }
      .sk-chip {
        width: 36px;
        height: 26px;
        border-radius: 5px;
      }

      /* Wallet card skeleton */
      .sk-wallet-list {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .sk-wallet-wrap {
        padding: 12px;
      }
      .sk-wallet-face {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 196px;
        padding: 18px;
        border-radius: var(--app-radius-lg);
        border: 1px solid var(--app-hairline);
        background: var(--app-surface);
      }
      .sk-divider {
        height: 1px;
        width: 100%;
        background: var(--app-hairline);
        margin: 16px 0 14px;
      }
      .sk-wallet-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin: 14px 2px 0;
      }

      /* Subscription pass skeleton */
      .sk-sub-card {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 14px;
        padding: 15px 16px 13px;
        border-radius: 16px;
      }
      .sk-sq-38 {
        width: 38px;
        height: 38px;
        border-radius: 11px;
      }

      /* Size helpers */
      .sk-full {
        width: 100%;
      }
      .sk-w-14 {
        width: 44px;
      }
      .sk-w-16 {
        width: 52px;
      }
      .sk-w-18 {
        width: 60px;
      }
      .sk-w-22 {
        width: 76px;
      }
      .sk-w-24 {
        width: 84px;
      }
      .sk-w-28 {
        width: 96px;
      }
      .sk-w-30 {
        width: 108px;
      }
      .sk-w-36 {
        width: 124px;
      }
      .sk-w-40 {
        width: 140px;
      }
      .sk-w-44 {
        width: 156px;
      }
      .sk-w-48 {
        width: 172px;
      }
      .sk-h-4 {
        height: 4px;
      }
      .sk-h-8 {
        height: 8px;
      }
      .sk-h-9 {
        height: 9px;
      }
      .sk-h-10 {
        height: 10px;
      }
      .sk-h-11 {
        height: 11px;
      }
      .sk-h-14 {
        height: 14px;
      }
      .sk-h-15 {
        height: 15px;
      }
      .sk-h-18 {
        height: 18px;
      }
      .sk-h-22 {
        height: 22px;
      }
      .sk-h-24 {
        height: 24px;
      }
      .sk-h-26 {
        height: 26px;
      }
      .sk-h-28 {
        height: 28px;
      }
      .sk-h-34 {
        height: 34px;
      }
      .sk-h-40 {
        height: 40px;
      }

      @keyframes sk-shimmer {
        0% {
          background-position: 200% 0;
        }
        100% {
          background-position: -200% 0;
        }
      }
    `,
  ],
})
export class CardSkeletonComponent {
  readonly variant = input<CardSkeletonVariant>('bank-card');
  readonly count = input<number>(2);
  readonly showOverview = input<boolean>(true);
  readonly ariaLabel = input<string>('Loading…');

  readonly items = computed(() => Array.from({ length: Math.max(1, this.count()) }, (_, i) => i));
}
