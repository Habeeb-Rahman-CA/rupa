import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { LucideAngularModule } from 'lucide-angular';

import { MpinService } from '@core/platform/mpin.service';
import { OverlayService } from '@core/ui/overlay.service';
import { AppChipComponent } from '@shared/ui/app-chip.component';
import { MpinDialogComponent, MpinDialogMode } from './mpin-sheet.component';

/**
 * Shared App Lock (MPIN) settings card used by both `SettingsPage` and the
 * standalone `AppLockPage`.
 */
@Component({
  selector: 'app-lock-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatButtonToggleModule, LucideAngularModule, AppChipComponent],
  template: `
    <section class="app-card lock-card" aria-label="App lock">
      <div class="lock-heading">
        @if (showIcon()) {
          <div class="lock-heading__icon"><lucide-icon name="lock" /></div>
        }
        <div class="heading-text">
          <h2>App lock (MPIN)</h2>
          @if (showSubtitle()) {
            <p>Require a PIN when the app launches or returns from the background.</p>
          }
        </div>
        <app-chip
          [status]="mpin.isConfigured() ? 'active' : null"
          [label]="mpin.isConfigured() ? 'On' : 'Off'"
        />
      </div>

      @if (mpin.isConfigured()) {
        <p class="status-hint">
          Locked on launch and after {{ autoLockLabel() }} in the background.
        </p>

        <div class="auto-lock">
          <span class="auto-lock-label">Auto-lock after</span>
          <mat-button-toggle-group
            [value]="mpin.autoLockSeconds()"
            (change)="setAutoLock($event.value)"
            aria-label="Auto-lock timeout"
          >
            <mat-button-toggle [value]="0">Immediately</mat-button-toggle>
            <mat-button-toggle [value]="60">1 minute</mat-button-toggle>
            <mat-button-toggle [value]="120">2 minutes</mat-button-toggle>
            <mat-button-toggle [value]="300">5 minutes</mat-button-toggle>
            <mat-button-toggle [value]="600">10 minutes</mat-button-toggle>
          </mat-button-toggle-group>
        </div>

        <div class="primary-actions">
          <button mat-stroked-button type="button" class="pill-btn" (click)="openMpin('change')">
            <lucide-icon name="key-round" /> Change MPIN
          </button>
          <button
            mat-stroked-button
            type="button"
            class="pill-btn lock-danger-btn"
            (click)="openMpin('disable')"
          >
            <lucide-icon name="lock-open" /> Turn off
          </button>
        </div>
      } @else {
        <p class="status-hint">
          Off by default. Set it up to require a PIN every time the app opens.
        </p>

        <div class="primary-actions">
          <button
            mat-flat-button
            color="primary"
            type="button"
            class="pill-btn"
            (click)="openMpin('setup')"
          >
            <lucide-icon name="lock" /> Set up App Lock
          </button>
        </div>
      }

      <ul class="lock-notes">
        <li>
          <lucide-icon name="shield" />
          <span>Forgot your PIN? Reset it from the lock screen while you're signed in.</span>
        </li>
      </ul>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .lock-card {
        padding: 16px;
      }
      .lock-heading {
        display: flex;
        align-items: flex-start;
        gap: 12px;
      }
      .lock-heading__icon {
        display: grid;
        place-items: center;
        width: 38px;
        height: 38px;
        flex: 0 0 auto;
        border-radius: 12px;
        background: rgba(99, 102, 241, 0.12);
        color: #3f4bb8;
      }
      .lock-heading h2 {
        margin: 0;
        color: var(--app-ink);
        font-size: 15px;
        font-weight: 700;
      }
      .lock-heading p {
        margin: 3px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.4;
      }
      .lock-danger-btn {
        color: var(--app-negative, #dc2626) !important;
      }
      .auto-lock {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 14px;
      }
      .auto-lock-label {
        color: var(--app-ink);
        font-size: 13px;
        font-weight: 600;
      }
      .auto-lock mat-button-toggle-group {
        align-self: flex-start;
      }
      .lock-notes {
        list-style: none;
        margin: 14px 0 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .lock-notes li {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.45;
      }
      .lock-notes lucide-icon {
        width: 15px;
        height: 15px;
        flex: 0 0 auto;
        margin-top: 1px;
      }
    `,
  ],
})
export class AppLockCardComponent {
  readonly mpin = inject(MpinService);
  private readonly overlays = inject(OverlayService);

  readonly showIcon = input(false);
  readonly showSubtitle = input(false);

  openMpin(mode: MpinDialogMode): void {
    this.overlays.openSheet(MpinDialogComponent, {
      data: { mode },
      disableClose: true,
    });
  }

  setAutoLock(seconds: number): void {
    this.mpin.setAutoLock(seconds);
  }

  autoLockLabel(): string {
    const s = this.mpin.autoLockSeconds();
    if (s <= 0) return 'immediately';
    const mins = Math.round(s / 60);
    return mins === 1 ? '1 minute' : `${mins} minutes`;
  }
}
