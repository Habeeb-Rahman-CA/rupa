import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';
import { APP_ICONS } from '../lucide-icons';

const REGISTERED_ICONS = new Set<string>(
  Object.keys(APP_ICONS).map((k) => k.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()),
);

export interface ConfirmDialogData {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  icon?: string;
}

/**
 * Themed confirmation dialog to replace window.confirm().
 * Usage:
 *   ConfirmDialogService.confirm(dialog, { title: '…' }) → Promise<boolean>
 */
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div class="cd-wrap" role="alertdialog" aria-modal="true">
      @if (resolvedIcon()) {
        <div class="cd-icon" [class.is-destructive]="data.destructive" aria-hidden="true">
          <lucide-icon [name]="resolvedIcon()!" />
        </div>
      }

      <h2 class="cd-title">{{ data.title }}</h2>
      @if (data.message) {
        <p class="cd-msg">{{ data.message }}</p>
      }

      <div class="cd-actions">
        <button type="button" class="cd-btn cd-cancel" (click)="close(false)">
          {{ data.cancelLabel ?? 'Cancel' }}
        </button>
        <button
          type="button"
          class="cd-btn"
          [class.cd-danger]="data.destructive"
          [class.cd-primary]="!data.destructive"
          (click)="close(true)"
        >
          {{ data.confirmLabel ?? 'Confirm' }}
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      .cd-wrap {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding: 24px 20px 20px;
        background: var(--app-surface);
        color: var(--app-ink);
      }
      .cd-icon {
        width: 52px;
        height: 52px;
        border-radius: 16px;
        display: grid;
        place-items: center;
        background: var(--app-accent-soft);
        color: var(--app-accent);
        border: 1px solid var(--app-hairline);
      }
      .cd-icon.is-destructive {
        background: var(--app-negative-soft);
        color: var(--app-negative);
        border-color: color-mix(in srgb, var(--app-negative) 22%, transparent);
      }
      .cd-icon lucide-icon {
        width: 22px;
        height: 22px;
      }
      .cd-title {
        margin: 16px 0 0;
        font-size: 17.5px;
        font-weight: 700;
        letter-spacing: -0.02em;
        line-height: 1.3;
        color: var(--app-ink);
      }
      .cd-msg {
        margin: 8px 0 0;
        max-width: 32ch;
        font-size: 13.5px;
        line-height: 1.5;
        color: var(--app-ink-muted);
      }
      .cd-actions {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        width: 100%;
        margin-top: 22px;
      }
      .cd-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 44px;
        padding: 0 16px;
        border-radius: 999px;
        font: inherit;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          border-color 140ms ease,
          opacity 140ms ease,
          transform 120ms ease;
      }
      .cd-btn:active {
        transform: scale(0.97);
      }
      .cd-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .cd-cancel {
        background: var(--app-input-bg);
        border: 1px solid var(--app-hairline);
        color: var(--app-ink);
      }
      .cd-cancel:hover {
        background: var(--app-bg-hover);
      }
      .cd-primary {
        background: var(--app-accent);
        border: 1px solid transparent;
        color: var(--app-ink-inverse);
      }
      .cd-primary:hover {
        opacity: 0.9;
      }
      .cd-danger {
        background: var(--app-negative);
        border: 1px solid transparent;
        color: #ffffff;
      }
      .cd-danger:hover {
        opacity: 0.9;
      }
    `,
  ],
})
export class ConfirmDialogComponent {
  private readonly ref = inject(MatDialogRef<ConfirmDialogComponent, boolean>);
  readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);

  readonly resolvedIcon = computed<string | null>(() => {
    const raw = this.data.icon;
    if (raw && REGISTERED_ICONS.has(raw.toLowerCase())) {
      return raw;
    }
    if (this.data.destructive) {
      return 'trash-2';
    }
    return raw ? 'check-circle' : null;
  });

  close(result: boolean): void {
    this.ref.close(result);
  }
}

/**
 * Helper — call this instead of window.confirm().
 */
export function openConfirm(dialog: MatDialog, data: ConfirmDialogData): Promise<boolean> {
  return new Promise((resolve) => {
    const ref = dialog.open<ConfirmDialogComponent, ConfirmDialogData, boolean>(
      ConfirmDialogComponent,
      {
        data,
        width: '360px',
        maxWidth: '92vw',
        panelClass: 'app-dialog-panel',
      },
    );
    ref.afterClosed().subscribe((r) => resolve(!!r));
  });
}
