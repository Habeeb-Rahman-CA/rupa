import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { LucideAngularModule } from 'lucide-angular';

import {
  SUBSCRIPTION_THEMES,
  Subscription,
  SubscriptionBillingCycle,
  SubscriptionStatus,
  SubscriptionTheme,
} from '../../core/models/domain.models';
import {
  CreateSubscriptionInput,
  detectSubscriptionTheme,
  SubscriptionsService,
  UpdateSubscriptionInput,
} from '../../core/services/subscriptions.service';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { DateFieldComponent } from '../../shared/components/date-field.component';
import { SelectFieldComponent, SelectOption } from '../../shared/components/select-field.component';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { AmountFieldComponent } from '../../shared/components/amount-field.component';
import { OverlayShellComponent } from '../../shared/components/overlay-shell.component';
import { ToastService } from '../../core/ui/toast.service';
import { toIsoDate, parseIsoDateOrNull } from '../../shared/utils/date-utils';
import { withSubmit } from '../../shared/utils/with-submit';

export interface SubscriptionDialogData {
  subscription?: Subscription;
}

@Component({
  selector: 'app-subscription-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonToggleModule,
    LucideAngularModule,
    DateFieldComponent,
    SelectFieldComponent,
    TextFieldComponent,
    AmountFieldComponent,
    OverlayShellComponent,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      [title]="isEdit ? 'Edit Subscription' : 'Add Subscription'"
      subtitle="Configure subscription plan, expiry, and billing details."
      maxWidth="640px"
      [primaryLabel]="isEdit ? 'Save changes' : 'Add Subscription'"
      [loading]="submitting()"
      [primaryDisabled]="!canSave()"
      (cancelClick)="close()"
      (primaryClick)="save()"
    >
      <div class="form-grid">
        <div class="full">
          <app-text-field
            label="Name"
            placeholder="e.g. Claude, Spotify, ChatGPT, Gym, Apple Music"
            leadIcon="tag"
            [value]="name()"
            [invalid]="touched() && !name().trim()"
            (valueChange)="onNameChange($any($event) ?? '')"
            [autofocus]="true"
          />
        </div>

        <!-- Theme Color Swatches -->
        <div class="full field-group theme-group">
          <div class="theme-header">
            <label class="ft-label">Theme Color</label>
            <span class="current-theme-label">{{ currentThemeTitle() }}</span>
          </div>
          <div class="theme-picker">
            @for (t of themeOptions; track t.id) {
              <button
                type="button"
                class="theme-swatch"
                [attr.data-theme]="t.id"
                [class.active]="theme() === t.id"
                (click)="selectTheme(t.id)"
                [title]="t.name + ' · ' + t.subtitle"
                [attr.aria-label]="t.name"
              >
                @if (theme() === t.id) {
                  <lucide-icon name="check" class="check-icon" />
                }
              </button>
            }
          </div>
        </div>

        <app-text-field
          label="Category"
          placeholder="e.g. AI, Audio, Fitness, Entertainment"
          leadIcon="layers-3"
          [value]="category()"
          (valueChange)="onCategoryChange($any($event) ?? '')"
        />
        <app-amount-field
          leadIcon="wallet"
          [value]="amount()"
          [invalid]="touched() && !amountValid()"
          (valueChange)="amount.set($event)"
        />

        <div class="full field-group">
          <label class="ft-label">Billing cycle</label>
          <mat-button-toggle-group
            [value]="billingCycle()"
            (change)="billingCycle.set($event.value)"
            hideSingleSelectionIndicator
            class="cycle-toggle"
          >
            <mat-button-toggle value="weekly">Weekly</mat-button-toggle>
            <mat-button-toggle value="monthly">Monthly</mat-button-toggle>
            <mat-button-toggle value="quarterly">Quarterly</mat-button-toggle>
            <mat-button-toggle value="yearly">Yearly</mat-button-toggle>
          </mat-button-toggle-group>
        </div>

        <app-date-field
          label="Start date"
          placeholder="When it started"
          [value]="startDate()"
          [invalid]="touched() && !startDate()"
          (valueChange)="startDate.set($event)"
        />
        <app-date-field
          label="Expiry date"
          placeholder="When the plan ends"
          [value]="endDate()"
          [invalid]="touched() && !endDateValid()"
          (valueChange)="endDate.set($event)"
        />

        <div class="full">
          <app-select-field
            label="Payment account"
            placeholder="Select an account"
            [options]="accountOptions()"
            [value]="paymentAccountId()"
            [invalid]="touched() && !paymentAccountId()"
            (valueChange)="paymentAccountId.set($any($event) || null)"
          />
        </div>

        <div class="full field-group">
          <label class="ft-label">Status</label>
          <mat-button-toggle-group
            [value]="status()"
            (change)="setStatus($event.value)"
            hideSingleSelectionIndicator
            class="status-toggle"
          >
            @for (option of statusOptions; track option.value) {
              <mat-button-toggle [value]="option.value">{{ option.label }}</mat-button-toggle>
            }
          </mat-button-toggle-group>
        </div>

        @if (status() === 'cancelled') {
          <div class="full">
            <app-date-field
              label="Cancelled on"
              placeholder="Cancellation date"
              [value]="cancelledOn()"
              (valueChange)="cancelledOn.set($event)"
            />
          </div>
        }

        <div class="full">
          <app-text-field
            label="Notes (optional)"
            placeholder="Trial details, plan tier, cancellation terms, or perks"
            leadIcon="sticky-note"
            [maxlength]="240"
            [value]="notes()"
            (valueChange)="notes.set($any($event) ?? '')"
          />
        </div>

        @if (isEdit && amountChanged()) {
          <div class="full price-notice">
            <lucide-icon name="trending-up" />
            <span>The amount change will be added to the price history.</span>
          </div>
        }
      </div>
    </app-overlay-shell>
  `,
  styles: [
    `
      /* Swatches */
      .theme-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin-bottom: 8px;
      }
      .current-theme-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--app-accent);
      }
      .theme-picker {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: center;
        padding: 4px 2px;
      }
      .theme-swatch {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
        display: grid;
        place-items: center;
        color: var(--mat-sys-on-primary);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.24);
        transition:
          transform 0.15s ease,
          box-shadow 0.15s ease,
          border-color 0.15s ease;
        padding: 0;
        background: transparent;
      }
      .theme-swatch:hover {
        transform: scale(1.1);
      }
      .theme-swatch.active {
        border-color: var(--mat-sys-on-primary);
        box-shadow:
          0 0 0 2px var(--app-canvas),
          0 0 0 4px var(--app-accent);
        transform: scale(1.14);
      }
      .theme-swatch .check-icon {
        width: 17px;
        height: 17px;
      }

      /* Swatch bubble colors */
      .theme-swatch[data-theme='mint'] {
        background: linear-gradient(135deg, #10a37f, #054e3b);
      }
      .theme-swatch[data-theme='neon'] {
        background: linear-gradient(135deg, #1db954, #0b5e28);
      }
      .theme-swatch[data-theme='rose'] {
        background: linear-gradient(135deg, #fc3c44, #8b004f);
      }
      .theme-swatch[data-theme='amber'] {
        background: linear-gradient(135deg, #ff6b35, #b43403);
      }
      .theme-swatch[data-theme='scarlet'] {
        background: linear-gradient(135deg, #e50914, #7f0007);
      }
      .theme-swatch[data-theme='slate'] {
        background: linear-gradient(135deg, #475569, #0f172a);
      }
      .theme-swatch[data-theme='violet'] {
        background: linear-gradient(135deg, #6366f1, #312e81);
      }
      .cycle-toggle,
      .status-toggle {
        display: flex;
        width: 100%;
        overflow-x: auto;
      }
      .cycle-toggle mat-button-toggle,
      .status-toggle mat-button-toggle {
        flex: 1 0 auto;
      }
      .date-help,
      .price-notice {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 12px;
        background: var(--app-accent-soft);
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.35;
      }
      .date-help lucide-icon,
      .price-notice lucide-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 auto;
        color: var(--app-accent);
      }
    `,
  ],
})
export class SubscriptionDialogComponent {
  private readonly toast = inject(ToastService);
  private readonly ref = inject(MatBottomSheetRef<SubscriptionDialogComponent>);
  private readonly data =
    inject<SubscriptionDialogData>(MAT_BOTTOM_SHEET_DATA, { optional: true }) ?? {};
  private readonly subscriptionsService = inject(SubscriptionsService);
  private readonly bankAccountsService = inject(BankAccountsService);

  readonly isEdit = !!this.data.subscription;
  readonly submitting = signal(false);
  readonly touched = signal(false);
  readonly name = signal(this.data.subscription?.name ?? '');
  readonly category = signal(this.data.subscription?.category ?? '');
  readonly amount = signal<number | null>(this.data.subscription?.amount ?? null);
  readonly billingCycle = signal<SubscriptionBillingCycle>(
    this.data.subscription?.billing_cycle ?? 'monthly',
  );
  readonly startDate = signal<Date | null>(
    parseIsoDateOrNull(this.data.subscription?.start_date) ?? new Date(),
  );
  readonly endDate = signal<Date | null>(
    parseIsoDateOrNull(this.data.subscription?.end_date) ??
      parseIsoDateOrNull(this.data.subscription?.next_renewal_date),
  );
  readonly paymentAccountId = signal<string | null>(
    this.data.subscription?.payment_account_id ?? null,
  );
  readonly status = signal<SubscriptionStatus>(this.data.subscription?.status ?? 'active');
  readonly cancelledOn = signal<Date | null>(
    parseIsoDateOrNull(this.data.subscription?.cancelled_on),
  );
  readonly notes = signal(this.data.subscription?.notes ?? '');

  readonly theme = signal<SubscriptionTheme>(
    this.data.subscription?.theme ?? detectSubscriptionTheme(this.name(), this.category()),
  );
  readonly userSelectedTheme = signal(!!this.data.subscription?.theme);

  readonly themeOptions = SUBSCRIPTION_THEMES;

  readonly currentThemeTitle = computed(() => {
    const active = this.theme();
    const found = SUBSCRIPTION_THEMES.find((item) => item.id === active);
    return found ? `${found.name} (${found.subtitle})` : 'Custom';
  });

  readonly statusOptions: Array<{ value: SubscriptionStatus; label: string }> = [
    { value: 'active', label: 'Active' },
    { value: 'paused', label: 'Paused' },
    { value: 'cancelled', label: 'Cancelled' },
    { value: 'expired', label: 'Expired' },
  ];

  readonly accountOptions = () =>
    this.bankAccountsService.bankAccounts().map<SelectOption<string>>((account) => ({
      value: account.id,
      label: account.is_primary
        ? `${account.bank_name} · ${account.account_name} ★`
        : `${account.bank_name} · ${account.account_name}`,
      icon: account.card_type === 'credit' ? 'credit-card' : 'landmark',
    }));

  onNameChange(val: string): void {
    this.name.set(val);
    if (!this.userSelectedTheme()) {
      const suggested = detectSubscriptionTheme(val, this.category());
      this.theme.set(suggested);
    }
  }

  onCategoryChange(val: string): void {
    this.category.set(val);
    if (!this.userSelectedTheme()) {
      const suggested = detectSubscriptionTheme(this.name(), val);
      this.theme.set(suggested);
    }
  }

  selectTheme(themeId: SubscriptionTheme): void {
    this.userSelectedTheme.set(true);
    this.theme.set(themeId);
  }

  amountChanged(): boolean {
    return (
      this.isEdit && this.amount() !== null && this.amount() !== this.data.subscription?.amount
    );
  }

  canSave(): boolean {
    const start = this.startDate();
    return (
      !!this.name().trim() &&
      this.amountValid() &&
      !!start &&
      this.endDateValid() &&
      !!this.paymentAccountId()
    );
  }

  endDateValid(): boolean {
    const end = this.endDate();
    const start = this.startDate();
    return !!end && !!start && end >= start;
  }

  amountValid(): boolean {
    const value = this.amount();
    return !!value && value > 0;
  }

  setStatus(value: SubscriptionStatus): void {
    this.status.set(value);
    if (value === 'cancelled' && !this.cancelledOn()) this.cancelledOn.set(new Date());
  }

  toNumber(value: string | number | null): number | null {
    return value === '' || value == null ? null : Number(value);
  }

  async save(): Promise<void> {
    this.touched.set(true);
    if (!this.canSave() || this.submitting()) return;

    const base = {
      name: this.name(),
      category: this.category(),
      amount: Number(this.amount()),
      billing_cycle: this.billingCycle(),
      start_date: toIsoDate(this.startDate()!),
      next_renewal_date: toIsoDate(this.endDate()!),
      end_date: toIsoDate(this.endDate()!),
      payment_account_id: this.paymentAccountId(),
      status: this.status(),
      theme: this.theme(),
      cancelled_on: this.cancelledOn() ? toIsoDate(this.cancelledOn()!) : null,
      notes: this.notes(),
    } satisfies CreateSubscriptionInput;

    await withSubmit(
      this.submitting,
      async () => {
        if (this.isEdit && this.data.subscription) {
          const changes: UpdateSubscriptionInput = {
            ...base,
            price_change_effective_on: toIsoDate(new Date()),
          };
          await this.subscriptionsService.update(this.data.subscription.id, changes);
          this.toast.success('Subscription updated.');
        } else {
          await this.subscriptionsService.create(base);
          this.toast.success('Subscription added.');
        }
        this.ref.dismiss({ saved: true });
      },
      (error) => this.toast.error(error, 'Couldn’t save subscription — please try again.'),
    );
  }

  close(): void {
    this.ref.dismiss();
  }
}
