import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
  computed,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { LucideAngularModule } from 'lucide-angular';

import { PageHeaderComponent } from '@shared/ui/page-header.component';
import { AppSpinnerComponent } from '@shared/ui/app-spinner.component';
import { AppChipComponent } from '@shared/ui/app-chip.component';
import { AppAvatarComponent } from '@shared/ui/app-avatar.component';
import { IconActionButtonComponent } from '@shared/ui/icon-action-button.component';
import { PushCategory, PushService, PushStatus } from '@core/platform/push.service';
import { ThemeService } from '@core/platform/theme.service';
import { AuthService } from '@core/platform/auth.service';
import { ProfileDialogComponent } from './profile-sheet.component';
import { OverlayService } from '@core/ui/overlay.service';
import { AppLockCardComponent } from './app-lock-card.component';
import { ResetDataDialogComponent } from './reset-data-sheet.component';
import { ImportDataDialogComponent } from './import-data-sheet.component';
import { ResetDataService } from '@core/platform/reset-data.service';
import { DataTransferService } from '@core/platform/data-transfer.service';
import { CategoriesService } from '@core/data/categories.service';
import { ApplicationFeaturesService } from '@core/platform/application-features.service';
import { getAvatarColor, getInitial } from '@shared/utils/avatar-utils';

const STATUS_META: Record<PushStatus, { label: string; hint: string }> = {
  unsupported: {
    label: 'Not supported',
    hint: 'This browser can’t show push notifications. Try Chrome or Edge, or open rūpa from your iPhone’s Home Screen.',
  },
  dev: {
    label: 'Not available',
    hint: 'Notifications only work in the published app.',
  },
  denied: {
    label: 'Blocked',
    hint: 'Notifications are blocked for this site. Allow them in your browser settings, then try again.',
  },
  misconfigured: {
    label: 'Not configured',
    hint: 'Push notifications are not configured on this server. Contact support to enable them.',
  },
  off: {
    label: 'Off',
    hint: 'Turn notifications on to get renewal reminders and low-balance alerts even when the app is closed.',
  },
  active: {
    label: 'On',
    hint: 'This device receives notifications',
  },
};

@Component({
  selector: 'app-settings-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatSlideToggleModule,
    AppSpinnerComponent,
    AppChipComponent,
    AppAvatarComponent,
    IconActionButtonComponent,
    MatButtonToggleModule,
    LucideAngularModule,
    PageHeaderComponent,
    AppLockCardComponent,
  ],
  template: `
    <app-page-header
      title="User Settings"
      subtitle="Profile, appearance, notifications and app lock"
    />

    <!-- ------------------------------ Profile ------------------- -->
    <section class="app-card settings-card profile-card" aria-label="Profile">
      <div class="profile-head">
        <app-avatar
          [name]="displayName()"
          [color]="avatarColor()"
          [initials]="initials()"
          [size]="56"
        />
        <div class="profile-info">
          <h2 class="profile-name">{{ displayName() }}</h2>
          <p class="profile-email">{{ userEmail() }}</p>
        </div>
      </div>
      <app-icon-action
        icon="pencil"
        size="md"
        ariaLabel="Edit profile"
        (clicked)="openProfileDialog()"
      />
    </section>

    <!-- ------------------------------ Appearance ------------------- -->
    <section class="app-card settings-card" aria-label="Appearance">
      <div class="section-heading">
        <div class="heading-text">
          <h2>Appearance</h2>
        </div>
        <app-chip [label]="themeLabel()" />
      </div>

      <p class="status-hint">Choose your preferred appearance.</p>

      <div class="theme-cards" role="radiogroup" aria-label="Theme">
        @for (opt of themeChoices; track opt.value) {
          <button
            type="button"
            class="theme-card"
            role="radio"
            [attr.aria-checked]="theme.theme() === opt.value"
            [class.active]="theme.theme() === opt.value"
            (click)="theme.setTheme(opt.value, $event)"
          >
            <div class="theme-thumb" [attr.data-mode]="opt.value" aria-hidden="true">
              <div class="thumb-bar"></div>
              <div class="thumb-row"></div>
              <div class="thumb-row short"></div>
              @if (theme.theme() === opt.value) {
                <span class="thumb-check"><lucide-icon name="check" /></span>
              }
            </div>
            <span class="theme-card-foot">
              <lucide-icon [name]="opt.icon" />
              <span>{{ opt.label }}</span>
            </span>
          </button>
        }
      </div>
    </section>

    <!-- ------------------------------ Push notifications ------------------- -->
    @if (pushNotificationsEnabled()) {
      <section class="app-card settings-card" aria-label="Push notifications">
        <div class="section-heading">
          <div class="heading-text">
            <h2>Push notifications</h2>
          </div>
          <div class="push-head-right">
            <app-chip [status]="push.status()" [label]="statusMeta().label" />
            @if (
              push.status() === 'off' || push.status() === 'denied' || push.status() === 'active'
            ) {
              <button
                type="button"
                class="power-toggle-btn"
                [class.active]="push.status() === 'active'"
                [disabled]="
                  push.busy() ||
                  (push.status() !== 'active' && push.checking() && push.permission() === 'granted')
                "
                (click)="push.status() === 'active' ? push.disable() : push.enable()"
                [attr.aria-label]="
                  push.status() === 'active'
                    ? 'Turn off notifications on this device'
                    : 'Turn on notifications on this device'
                "
                [title]="
                  push.status() === 'active' ? 'Turn off on this device' : 'Turn on on this device'
                "
              >
                @if (
                  push.busy() ||
                  (push.status() !== 'active' && push.checking() && push.permission() === 'granted')
                ) {
                  <app-spinner size="button" />
                } @else {
                  <lucide-icon name="power" />
                }
              </button>
            }
          </div>
        </div>

        <p class="status-hint">{{ statusMeta().hint }}</p>

        @if (push.message(); as msg) {
          <p class="feedback" [class.error]="push.status() === 'denied'">{{ msg }}</p>
        }

        <ul class="category-list">
          <li class="category-row">
            <div class="category-text">
              <span class="category-name">Renewals</span>
              <span class="category-desc">When a subscription is about to renew</span>
            </div>
            <mat-slide-toggle
              color="primary"
              [checked]="push.renewalsEnabled()"
              [disabled]="push.busy() || push.isCategoryBusy('renewals')"
              (change)="setCategory('renewals', $event.checked)"
              aria-label="Renewal reminders"
            />
          </li>
          <li class="category-row">
            <div class="category-text">
              <span class="category-name">Low balance</span>
              <span class="category-desc">Alert me when a wallet drops to its alert level</span>
            </div>
            <mat-slide-toggle
              color="primary"
              [checked]="push.lowBalanceEnabled()"
              [disabled]="push.busy() || push.isCategoryBusy('low_balance')"
              (change)="setCategory('low_balance', $event.checked)"
              aria-label="Low balance alerts"
            />
          </li>
          <li class="category-row">
            <div class="category-text">
              <span class="category-name">Budget alerts</span>
              <span class="category-desc">When spending nears the budget limit.</span>
            </div>
            <mat-slide-toggle
              color="primary"
              [checked]="push.budgetEnabled()"
              [disabled]="push.busy() || push.isCategoryBusy('budget')"
              (change)="setCategory('budget', $event.checked)"
              aria-label="Budget alerts"
            />
          </li>
          <li class="category-row">
            <div class="category-text">
              <span class="category-name">Daily expense summary</span>
              <span class="category-desc">Yesterday’s total spending at 8 AM.</span>
            </div>
            <mat-slide-toggle
              color="primary"
              [checked]="push.dailyExpenseEnabled()"
              [disabled]="push.busy() || push.isCategoryBusy('daily_expense')"
              (change)="setCategory('daily_expense', $event.checked)"
              aria-label="Daily expense summary"
            />
          </li>
          <li class="category-row">
            <div class="category-text">
              <span class="category-name">Daily confirm</span>
              <span class="category-desc">Confirm today’s transactions at 10 PM.</span>
            </div>
            <mat-slide-toggle
              color="primary"
              [checked]="push.dailyConfirmEnabled()"
              [disabled]="push.busy() || push.isCategoryBusy('daily_confirm')"
              (change)="setCategory('daily_confirm', $event.checked)"
              aria-label="Daily transaction confirm"
            />
          </li>
          <li class="category-row">
            <div class="category-text">
              <span class="category-name">Weekly expense summary</span>
              <span class="category-desc">Every Monday, show last week’s total spending</span>
            </div>
            <mat-slide-toggle
              color="primary"
              [checked]="push.weeklyExpenseEnabled()"
              [disabled]="push.busy() || push.isCategoryBusy('weekly_expense')"
              (change)="setCategory('weekly_expense', $event.checked)"
              aria-label="Weekly expense summary"
            />
          </li>
          <li class="category-row">
            <div class="category-text">
              <span class="category-name">Monthly expense summary</span>
              <span class="category-desc">On the 1st, show last month’s total spending</span>
            </div>
            <mat-slide-toggle
              color="primary"
              [checked]="push.monthlyExpenseEnabled()"
              [disabled]="push.busy() || push.isCategoryBusy('monthly_expense')"
              (change)="setCategory('monthly_expense', $event.checked)"
              aria-label="Monthly expense summary"
            />
          </li>
        </ul>

        <ul class="notes">
          <li>
            <lucide-icon name="smartphone" />
            <span>Turn notifications on separately on each device.</span>
          </li>
        </ul>
      </section>
    }

    <!-- ------------------------------ App lock ------------------- -->
    @if (appLockEnabled()) {
      <app-lock-card class="settings-card-host" />
    }

    <!-- ------------------------------ Reset user data ------------------- -->
    @if (dataResetEnabled()) {
      <section class="app-card settings-card reset-card" aria-label="Reset user data">
        <div class="section-heading">
          <div class="heading-text">
            <h2>Reset user data</h2>
          </div>
          <app-chip status="denied" label="Danger" />
        </div>

        <p class="status-hint">
          Start over by deleting selected data like transactions, debts, cards, wallets and more.
          You choose what goes, confirm with your account password, and your session is refreshed.
          Deletion can’t be undone.
        </p>

        <div class="reset-action">
          <button type="button" class="reset-danger-btn" (click)="openResetDialog()">
            <lucide-icon name="trash-2" />
            <span>Reset data</span>
          </button>
        </div>
      </section>
    }

    <!-- ------------------------------ Export & Import ------------------- -->
    @if (showExportImportCard()) {
      <section class="app-card settings-card export-card" aria-label="Export and import user data">
        <div class="section-heading">
          <div class="heading-text">
            <h2>Export &amp; import</h2>
          </div>
          <app-chip label="Export" />
        </div>

        <p class="status-hint">
          Export all your data to an .xlsx workbook, or import a previously exported workbook to
          fully restore an account. Import wipes and replaces all data in this account.
        </p>

        <div class="primary-actions">
          @if (exportEnabled()) {
            <button mat-flat-button type="button" class="pill-btn" (click)="exportData()">
              <lucide-icon name="download" /> Export data
            </button>
          }
          @if (importEnabled()) {
            <button mat-flat-button type="button" class="pill-btn" (click)="openImportDialog()">
              <lucide-icon name="upload" /> Import data
            </button>
          }
        </div>

        <input
          type="file"
          accept=".xlsx"
          #importFileInput
          (change)="onImportFile($event)"
          class="hidden-input"
        />
      </section>
    }
  `,
  styles: [
    `
      .settings-card {
        padding: 16px;
        margin: 0 0 16px;
      }

      .profile-card {
        padding: 16px;
        margin: 0 0 16px;
        position: relative;
      }

      .profile-head {
        display: flex;
        align-items: center;
        gap: 16px;
      }
      .edit-card-btn {
        position: absolute;
        bottom: 16px;
        right: 16px;
        width: 34px;
        height: 34px;
        padding: 0;
        border-radius: 50%;
        background: var(--app-ink) !important;
        color: var(--app-ink-inverse) !important;
        border: none;
        display: grid;
        place-items: center;
      }
      .edit-card-btn lucide-icon {
        width: 16px;
        height: 16px;
        color: var(--app-ink-inverse) !important;
      }
      .profile-info {
        min-width: 0;
      }
      .profile-name {
        margin: 0;
        color: var(--app-ink);
        font-size: 17px;
        font-weight: 700;
        letter-spacing: -0.01em;
      }
      .profile-email {
        margin: 2px 0 0;
        color: var(--app-ink-muted);
        font-size: 13px;
        line-height: 1.35;
      }
      .profile-hint {
        margin: 10px 0 0;
        color: var(--app-ink-muted);
        font-size: 12.5px;
        line-height: 1.45;
      }

      .section-heading {
        display: flex;
        align-items: flex-start;
        gap: 12px;
      }
      .heading-icon {
        display: grid;
        place-items: center;
        width: 38px;
        height: 38px;
        flex: 0 0 auto;
        border-radius: 12px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .section-heading h2 {
        margin: 0;
        color: var(--app-ink);
        font-size: 15px;
        font-weight: 700;
      }
      .section-heading p {
        margin: 3px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.4;
      }

      .feedback {
        margin: 8px 0 0;
        padding: 9px 11px;
        border-radius: 11px;
        background: var(--app-accent-soft);
        color: var(--app-ink);
        font-size: 12.5px;
        line-height: 1.45;
      }
      .feedback.error {
        background: var(--app-negative-soft, rgba(239, 68, 68, 0.1));
        color: var(--app-negative, #dc2626);
      }

      .category-list {
        list-style: none;
        margin: 16px 0 0;
        padding: 0;
        border-top: 1px solid var(--app-hairline);
      }
      .category-row {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 2px;
        border-bottom: 1px solid var(--app-hairline);
      }
      .category-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .category-name {
        color: var(--app-ink);
        font-size: 13.5px;
        font-weight: 600;
      }
      .category-desc {
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.35;
      }

      .notes {
        list-style: none;
        margin: 14px 0 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .notes li {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.45;
      }
      .notes lucide-icon {
        width: 15px;
        height: 15px;
        flex: 0 0 auto;
        margin-top: 1px;
      }

      .push-head-right {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex: 0 0 auto;
      }
      .power-toggle-btn {
        display: grid;
        place-items: center;
        width: 34px;
        height: 34px;
        padding: 0;
        border: 1px solid var(--app-hairline);
        border-radius: 999px;
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
        cursor: pointer;
        transition:
          background-color 150ms ease,
          border-color 150ms ease,
          color 150ms ease,
          transform 130ms ease;
      }
      .power-toggle-btn lucide-icon {
        width: 16px;
        height: 16px;
      }
      .power-toggle-btn:hover:not(:disabled) {
        border-color: var(--app-ink-subtle);
        color: var(--app-ink);
      }
      .power-toggle-btn.active {
        border-color: var(--app-positive);
        background: var(--app-positive-soft);
        color: var(--app-positive);
      }
      .power-toggle-btn:active:not(:disabled) {
        transform: scale(0.92);
      }
      .power-toggle-btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .power-toggle-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }

      .settings-card-host {
        margin: 0 0 16px;
      }

      .reset-card {
        border: 1px solid rgba(239, 68, 68, 0.2);
      }
      .reset-action {
        margin-top: 16px;
      }
      .reset-danger-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 44px;
        padding: 0 22px;
        border: 1px solid var(--app-negative);
        border-radius: 14px;
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font: inherit;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
        transition:
          background-color 150ms ease,
          color 150ms ease,
          transform 130ms ease;
      }
      .reset-danger-btn lucide-icon {
        width: 16px;
        height: 16px;
      }
      .reset-danger-btn:hover {
        background: var(--app-negative);
        color: #ffffff;
      }
      .reset-danger-btn:active {
        transform: scale(0.98);
      }
      .reset-danger-btn:focus-visible {
        outline: 2px solid var(--app-negative, #ef4444);
        outline-offset: 2px;
      }
      @media (max-width: 640px) {
        .reset-danger-btn {
          width: 100%;
        }
      }

      .hidden-input {
        display: none;
      }

      .theme-cards {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
        margin-top: 14px;
      }
      .theme-card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px;
        border: 1.5px solid var(--app-hairline);
        border-radius: 16px;
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
        font: inherit;
        cursor: pointer;
        text-align: left;
        transition:
          border-color 160ms ease,
          background-color 160ms ease,
          transform 140ms ease,
          box-shadow 160ms ease;
      }
      .theme-card:hover {
        border-color: var(--app-ink-subtle);
      }
      .theme-card:active {
        transform: scale(0.97);
      }
      .theme-card.active {
        border-color: var(--app-accent);
        background: var(--app-surface);
        color: var(--app-ink);
        box-shadow: 0 0 0 3px var(--app-accent-soft);
      }
      .theme-card:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .theme-thumb {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 5px;
        height: 54px;
        padding: 9px;
        border-radius: 10px;
        border: 1px solid rgba(15, 17, 20, 0.08);
        overflow: hidden;
      }
      .theme-thumb[data-mode='light'] {
        background: #f5f5f7;
      }
      .theme-thumb[data-mode='dark'] {
        background: #14161b;
        border-color: rgba(255, 255, 255, 0.08);
      }
      .theme-thumb[data-mode='system'] {
        background: linear-gradient(135deg, #f5f5f7 50%, #14161b 50%);
      }
      .thumb-bar {
        width: 44%;
        height: 6px;
        border-radius: 999px;
        background: rgba(15, 17, 20, 0.22);
      }
      .thumb-row {
        width: 82%;
        height: 7px;
        border-radius: 4px;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(15, 17, 20, 0.08);
      }
      .thumb-row.short {
        width: 58%;
      }
      .theme-thumb[data-mode='dark'] .thumb-bar {
        background: rgba(255, 255, 255, 0.28);
      }
      .theme-thumb[data-mode='dark'] .thumb-row {
        background: #22252d;
        box-shadow: none;
      }
      .theme-thumb[data-mode='system'] .thumb-bar {
        background: rgba(100, 116, 139, 0.45);
      }
      .theme-thumb[data-mode='system'] .thumb-row {
        background: rgba(255, 255, 255, 0.72);
      }
      .thumb-check {
        position: absolute;
        top: 6px;
        right: 6px;
        display: grid;
        place-items: center;
        width: 18px;
        height: 18px;
        border-radius: 999px;
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
      }
      .thumb-check lucide-icon {
        width: 11px;
        height: 11px;
      }
      .theme-card-foot {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        font-size: 12.5px;
        font-weight: 600;
      }
      .theme-card-foot lucide-icon {
        width: 14px;
        height: 14px;
      }
    `,
  ],
})
export class SettingsPage {
  readonly push = inject(PushService);
  readonly theme = inject(ThemeService);
  readonly themeChoices: Array<{
    value: 'light' | 'dark' | 'system';
    label: string;
    icon: string;
  }> = [
    { value: 'light', label: 'Light', icon: 'sun' },
    { value: 'dark', label: 'Dark', icon: 'moon' },
    { value: 'system', label: 'System', icon: 'monitor' },
  ];
  /** Preference shown on the Appearance chip: Light / Dark / System. */
  readonly themeLabel = computed(() => {
    const t = this.theme.theme();
    return t === 'light' ? 'Light' : t === 'dark' ? 'Dark' : 'System';
  });
  readonly auth = inject(AuthService);
  private readonly resetData = inject(ResetDataService);
  private readonly dataTransfer = inject(DataTransferService);
  private readonly categories = inject(CategoriesService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);
  private readonly dialog = inject(MatDialog);
  private readonly overlays = inject(OverlayService);
  private readonly destroyRef = inject(DestroyRef);

  readonly user = this.auth.user;
  readonly userEmail = computed(() => this.user()?.email ?? '');

  constructor() {
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.applicationFeatures.loadFeatures();
      } else {
        this.applicationFeatures.features.set([]);
        this.applicationFeatures.featuresLoaded.set(false);
      }
    });
  }
  readonly meta = computed(() => (this.user()?.user_metadata ?? {}) as Record<string, unknown>);
  readonly displayName = computed(() => {
    const meta = this.meta();
    const nameRaw = meta['name'];
    const fullRaw = meta['full_name'];
    const name =
      (typeof nameRaw === 'string' ? nameRaw : '') || (typeof fullRaw === 'string' ? fullRaw : '');
    if (name && name.trim()) return name.trim();
    const email = this.userEmail();
    if (!email) return '—';
    return email.split('@')[0];
  });
  readonly avatarColor = computed<string>(() => {
    const color =
      typeof this.meta()['avatar_color'] === 'string' ? this.meta()['avatar_color'] : '';
    return String(color || getAvatarColor(this.displayName()));
  });
  readonly initials = computed(() => getInitial(this.displayName()));

  statusMeta() {
    return STATUS_META[this.push.status()];
  }

  setCategory(category: PushCategory, enabled: boolean): void {
    void this.push.setCategory(category, enabled);
  }

  openProfileDialog(): void {
    this.overlays.openSheet(ProfileDialogComponent, {
      data: {
        name: this.displayName(),
        email: this.userEmail(),
        avatarColor: this.avatarColor(),
      },
    });
  }

  openResetDialog(): void {
    this.overlays.openSheet(ResetDataDialogComponent, { disableClose: true });
  }

  async exportData(): Promise<void> {
    try {
      await this.dataTransfer.exportXlsx(this.categories.categories());
    } catch (err: unknown) {
      // eslint-disable-next-line no-console
      console.error('Export failed', err);
      alert('Could not export data. Please try again.');
    }
  }

  readonly importEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('IMPORT'),
  );
  readonly exportEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('EXPORT'),
  );
  readonly showExportImportCard = computed(() => this.importEnabled() || this.exportEnabled());
  readonly pushNotificationsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('PUSH_NOTIFICATIONS'),
  );
  readonly appLockEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('APP_LOCK'),
  );
  readonly dataResetEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('DATA_RESET'),
  );

  openImportDialog(): void {
    this.overlays.openSheet(ImportDataDialogComponent, { disableClose: true });
  }

  async onImportFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    input.value = '';

    try {
      await this.dataTransfer.importXlsx(file);
      // eslint-disable-next-line no-console
      console.log('Import complete');
      // Full reload so every service, cache and signal starts clean.
      setTimeout(() => window.location.reload(), 1400);
    } catch (err: unknown) {
      // eslint-disable-next-line no-console
      console.error('Import failed', err);
      alert('Could not import data. Please try again.');
    }
  }
}
