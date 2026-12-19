import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { LucideAngularModule } from 'lucide-angular';

import { ResetDataService, ResetGroupId } from '@core/platform/reset-data.service';
import { AuthService } from '@core/platform/auth.service';
import { TextFieldComponent } from '@shared/forms/text-field.component';
import { getErrorMessage } from '@shared/utils/error-utils';
import { ToastService } from '@core/ui/toast.service';
import { AppNoticeComponent } from '@shared/ui/app-notice.component';
import { OverlayShellComponent } from '@shared/overlays/overlay-shell.component';

type Stage = 'select' | 'password' | 'confirm';

/**
 * Settings → "Reset user data" flow.
 *
 * Stages:
 *   select   : pick which data groups to wipe (linked groups get pre-checked
 *              and locked) plus optional device-local data.
 *   password : verify the account password via signInWithPassword — the only
 *              password check Supabase exposes to clients.
 *   confirm  : type RESET, then run the wipe RPC, clear device data and
 *              reload the app so every service starts from a clean state.
 *
 * Nothing is deleted before the final stage; the dialog is never closeable
 * by backdrop click while a stage with input is active (disableClose).
 */
@Component({
  selector: 'app-reset-data-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    LucideAngularModule,
    TextFieldComponent,
    AppNoticeComponent,
    OverlayShellComponent,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      [customFooter]="true"
      [title]="title()"
      [subtitle]="subtitle()"
      maxWidth="400px"
    >
      @if (error(); as err) {
        <app-notice type="error" icon="alert-circle" [message]="err" />
      }

      @if (stage() === 'select') {
        <div class="select-toolbar">
          <span class="select-count">{{ selectionCount() }}</span>
          <button type="button" class="link-btn" (click)="toggleAll()">
            {{ allSelected() ? 'Clear all' : 'Select all' }}
          </button>
        </div>

        <ul class="group-list">
          @for (group of reset.groups; track group.id) {
            <li>
              <label
                class="group-row"
                [class.checked]="isChecked(group.id)"
                [class.disabled]="isForced(group.id)"
              >
                <div class="group-text">
                  <span class="group-name">
                    {{ group.label }}
                    @if (isForced(group.id)) {
                      <span class="linked-chip">linked — required</span>
                    }
                  </span>
                  <span class="group-desc">{{ group.hint }}</span>
                </div>
                <input
                  type="checkbox"
                  class="round-check-input"
                  [checked]="isChecked(group.id)"
                  [disabled]="isForced(group.id)"
                  (change)="toggle(group.id, $any($event.target).checked)"
                  [attr.aria-label]="group.label"
                />
                <span class="round-check-circle" aria-hidden="true">
                  @if (isChecked(group.id)) {
                    <lucide-icon name="check" />
                  }
                </span>
              </label>
            </li>
          }
          <li>
            <label class="group-row" [class.checked]="device()">
              <div class="group-text">
                <span class="group-name">Device data</span>
                <span class="group-desc"
                  >App lock (MPIN), theme and local preferences on this device.</span
                >
              </div>
              <input
                type="checkbox"
                class="round-check-input"
                [checked]="device()"
                (change)="device.set($any($event.target).checked)"
                aria-label="Device data"
              />
              <span class="round-check-circle" aria-hidden="true">
                @if (device()) {
                  <lucide-icon name="check" />
                }
              </span>
            </label>
          </li>
        </ul>

        <p class="hint">
          Linked groups are required by the selection and are removed together with it — they’re
          checked for you. Your account and sign-in are not affected.
        </p>

        @if (forcedGroups().length > 0) {
          <div class="forced-warning">
            <lucide-icon name="alert-triangle" />
            <span class="forced-message">
              {{ forcedGroups().length }} more group{{
                forcedGroups().length === 1 ? '' : 's'
              }}
              will be deleted too: {{ forcedLabels() }}
            </span>
          </div>
        }
      }

      @if (stage() === 'password') {
        <p class="hint strong">
          Deleting is permanent. Confirm it’s you by entering the account password for
          {{ email() }}.
        </p>
        <app-text-field
          label="Account password"
          type="password"
          placeholder="Your password"
          leadIcon="key-round"
          autocomplete="current-password"
          [value]="password()"
          (valueChange)="password.set($any($event) ?? '')"
          (enter)="verify()"
          [autofocus]="true"
        />
      }

      @if (stage() === 'confirm') {
        <div class="summary">
          <p class="summary-title">This will permanently delete:</p>
          <ul class="summary-list">
            @for (label of summaryLabels(); track label) {
              <li>
                <lucide-icon name="trash-2" />
                <span>{{ label }}</span>
              </li>
            }
          </ul>
        </div>

        <app-text-field
          label="Type RESET to confirm"
          placeholder="RESET"
          leadIcon="alert-circle"
          [value]="confirmText()"
          (valueChange)="confirmText.set($any($event) ?? '')"
          (enter)="execute()"
        />
        <p class="hint">This can’t be undone. Recovery is not possible after deletion.</p>
      }
      <ng-container overlay-actions>
        <button mat-button type="button" class="cancel-btn" [disabled]="busy()" (click)="back()">
          {{ stage() === 'select' ? 'Cancel' : 'Back' }}
        </button>

        @if (stage() === 'select') {
          <button
            mat-flat-button
            color="primary"
            type="button"
            [disabled]="!canContinue()"
            (click)="goToPassword()"
          >
            Continue
          </button>
        } @else if (stage() === 'password') {
          <button
            mat-flat-button
            color="primary"
            type="button"
            [disabled]="busy() || !password()"
            (click)="verify()"
          >
            @if (busy()) {
              Checking…
            } @else {
              Verify
            }
          </button>
        } @else {
          <button
            mat-flat-button
            class="danger-flat"
            type="button"
            [disabled]="busy() || !canExecute()"
            (click)="execute()"
          >
            @if (busy()) {
              Deleting…
            } @else {
              Delete selected data
            }
          </button>
        }
      </ng-container>
    </app-overlay-shell>
  `,
  styles: [
    `
      /* ---- select stage ---- */
      .select-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .select-count {
        color: var(--app-ink-muted);
        font-size: 12px;
        font-weight: 600;
      }
      /* Same plain accent link-button as interest/pay-debt dialogs. */
      .link-btn {
        border: 0;
        background: transparent;
        padding: 0;
        color: var(--app-accent);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .link-btn:hover {
        text-decoration: underline;
      }

      .group-list {
        list-style: none;
        margin: 0;
        padding: 0;
        border-top: 1px solid var(--app-hairline);
      }
      .group-row {
        position: relative;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 4px;
        border-bottom: 1px solid var(--app-hairline);
        cursor: pointer;
      }
      .group-row.disabled {
        cursor: not-allowed;
        opacity: 0.72;
      }
      .round-check-input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }
      .round-check-circle {
        display: grid;
        place-items: center;
        width: 22px;
        height: 22px;
        flex: 0 0 auto;
        border: 2px solid var(--app-ink-muted);
        border-radius: 999px;
        background: var(--app-surface);
        color: var(--mat-sys-on-primary);
        box-sizing: border-box;
        transition:
          background-color 150ms ease,
          border-color 150ms ease;
      }
      .round-check-circle lucide-icon {
        width: 13px;
        height: 13px;
      }
      .group-row.checked .round-check-circle {
        border-color: var(--app-ink-dark);
        background: var(--app-ink-dark);
      }
      .group-row:has(.round-check-input:focus-visible) .round-check-circle {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .group-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .group-name {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--app-ink);
        font-size: 13.5px;
        font-weight: 600;
      }
      .group-desc {
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.35;
      }
      .linked-chip {
        padding: 2px 7px;
        border-radius: 999px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }

      .forced-warning {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 12px;
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font-size: 12px;
        font-weight: 600;
        line-height: 1.35;
        margin-top: 8px;
      }
      .forced-warning lucide-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 auto;
        margin-top: 1px;
      }

      /* ---- password / confirm stages ---- */
      .hint {
        margin: 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.45;
      }
      .hint.strong {
        color: var(--app-ink);
        font-weight: 500;
      }

      .summary {
        padding: 12px;
        border-radius: 12px;
        background: var(--app-negative-soft);
      }
      .summary-title {
        margin: 0 0 8px;
        color: var(--app-negative);
        font-size: 12.5px;
        font-weight: 700;
      }
      .summary-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .summary-list li {
        display: flex;
        align-items: center;
        gap: 7px;
        color: var(--app-ink);
        font-size: 12.5px;
        font-weight: 600;
      }
      .summary-list lucide-icon {
        width: 13px;
        height: 13px;
        flex: 0 0 auto;
        color: var(--app-negative);
      }

      .danger-flat {
        background: var(--app-negative, #dc2626) !important;
        color: #fff !important;
      }
    `,
  ],
})
export class ResetDataDialogComponent {
  readonly ref = inject<MatBottomSheetRef<ResetDataDialogComponent, boolean>>(MatBottomSheetRef);

  readonly reset = inject(ResetDataService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);

  readonly stage = signal<Stage>('select');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** Raw user picks — forced ("linked") groups are not stored here. */
  readonly base = signal<Set<ResetGroupId>>(new Set());
  readonly device = signal(false);
  readonly password = signal('');
  readonly confirmText = signal('');

  readonly email = computed(() => this.auth.user()?.email ?? 'your account');
  readonly effective = computed(() => this.reset.expandSelection(this.base()));

  readonly allGroupIds: readonly ResetGroupId[] = this.reset.groups.map((g) => g.id);
  readonly allSelected = computed(() => this.allGroupIds.every((id) => this.base().has(id)));

  readonly selectionCount = computed(() => {
    const db = this.effective().size;
    const parts: string[] = [];
    parts.push(`${db} data group${db === 1 ? '' : 's'}`);
    if (this.device()) parts.push('device data');
    return parts.join(' + ');
  });

  readonly forcedGroups = computed<ResetGroupId[]>(() => {
    const base = this.base();
    return this.allGroupIds.filter((id) => this.reset.isForced(base, id));
  });

  readonly forcedLabels = computed<string>(() => {
    const labels = this.forcedGroups()
      .map((id) => this.reset.groups.find((g) => g.id === id)?.label)
      .filter(Boolean);
    return labels.join(', ');
  });

  readonly canContinue = computed(() => this.base().size > 0 || this.device());
  readonly canExecute = computed(() => this.confirmText().trim() === 'RESET' && this.canContinue());

  readonly title = computed(() => {
    switch (this.stage()) {
      case 'select':
        return 'Reset user data';
      case 'password':
        return 'Confirm your password';
      case 'confirm':
        return 'Delete permanently?';
    }
  });

  readonly subtitle = computed(() => {
    switch (this.stage()) {
      case 'select':
        return 'Choose what to delete. Nothing is removed until you confirm.';
      case 'password':
        return 'This proves it’s you before anything is deleted.';
      case 'confirm':
        return 'Last step — this cannot be undone.';
    }
  });

  readonly summaryLabels = computed<string[]>(() => {
    const labels = this.reset.groups.filter((g) => this.effective().has(g.id)).map((g) => g.label);
    if (this.device()) labels.push('Device data (this device)');
    return labels;
  });

  // ------------------------------------------------------------- select

  isChecked(id: ResetGroupId): boolean {
    return this.effective().has(id);
  }

  isForced(id: ResetGroupId): boolean {
    return this.reset.isForced(this.base(), id);
  }

  toggle(id: ResetGroupId, checked: boolean): void {
    if (this.isForced(id)) return;
    this.base.update((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    this.error.set(null);
  }

  toggleAll(): void {
    this.base.set(this.allSelected() ? new Set() : new Set(this.allGroupIds));
    this.error.set(null);
  }

  goToPassword(): void {
    if (!this.canContinue()) return;
    this.error.set(null);
    this.password.set('');
    this.stage.set('password');
  }

  // ----------------------------------------------------------- password

  async verify(): Promise<void> {
    if (this.busy() || !this.password()) return;
    this.busy.set(true);
    this.error.set(null);
    const result = await this.reset.verifyPassword(this.password());
    this.busy.set(false);
    if (!result.ok) {
      this.error.set(result.error ?? 'Couldn’t verify your password.');
      this.password.set('');
      return;
    }
    this.password.set('');
    this.stage.set('confirm');
  }

  // ------------------------------------------------------------ confirm

  async execute(): Promise<void> {
    if (this.busy() || !this.canExecute()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const groups = [...this.effective()];
      if (groups.length > 0) {
        await this.reset.resetGroups(groups);
      }
      if (this.device()) {
        this.reset.clearDeviceData();
      }
      this.toast.success('Your data has been reset.');
      this.ref.dismiss(true);
      // Full reload so every service, cache and signal starts clean.
      setTimeout(() => window.location.reload(), 1400);
    } catch (err: unknown) {
      this.error.set(getErrorMessage(err, 'Couldn’t reset your data.'));
      this.busy.set(false);
    }
    // `busy` stays true on success — the reload is imminent.
  }

  back(): void {
    if (this.busy()) return;
    this.error.set(null);
    if (this.stage() === 'select') {
      this.ref.dismiss(false);
      return;
    }
    if (this.stage() === 'confirm') {
      this.stage.set('password');
      return;
    }
    this.password.set('');
    this.stage.set('select');
  }
}
