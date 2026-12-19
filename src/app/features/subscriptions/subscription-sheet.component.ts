import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { LucideAngularModule } from 'lucide-angular';

import {
  SUBSCRIPTION_THEMES,
  Subscription,
  SubscriptionBillingCycle,
  SubscriptionStatus,
  SubscriptionTheme,
} from '@core/models/domain.models';
import {
  CreateSubscriptionInput,
  detectSubscriptionTheme,
  SubscriptionsService,
  UpdateSubscriptionInput,
} from '@core/data/subscriptions.service';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { DateFieldComponent } from '@shared/forms/date-field.component';
import { SelectFieldComponent, SelectOption } from '@shared/forms/select-field.component';
import { AmountFieldComponent } from '@shared/forms/amount-field.component';
import { OverlayShellComponent } from '@shared/overlays/overlay-shell.component';
import { ToastService } from '@core/ui/toast.service';
import { formatInr } from '@shared/utils/currency-utils';
import { toIsoDate, parseIsoDateOrNull } from '@shared/utils/date-utils';
import { withSubmit } from '@shared/utils/with-submit';

export interface SubscriptionDialogData {
  subscription?: Subscription;
}

const SUBSCRIPTION_ICONS: readonly string[] = [
  'repeat',
  'sparkles',
  'bot',
  'music',
  'tv',
  'play',
  'dumbbell',
  'zap',
  'apple',
  'smartphone',
  'wifi',
  'shield',
  'star',
];

function extractStoredIcon(notes: string | null | undefined): string | null {
  if (!notes || !notes.startsWith('icon:')) return null;
  const name = notes.slice(5).trim();
  return SUBSCRIPTION_ICONS.includes(name) ? name : null;
}

@Component({
  selector: 'app-subscription-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LucideAngularModule,
    DateFieldComponent,
    SelectFieldComponent,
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
      <!-- Live Subscription Card Preview -->
      <div class="sub-preview-wrap">
        <div class="sub-preview-card" [attr.data-theme]="theme()">
          <div class="sub-preview-head">
            <div class="sub-preview-identity">
              <button
                type="button"
                class="sub-preview-icon"
                (click)="cycleIcon()"
                [attr.aria-label]="'Change subscription icon: ' + icon()"
                title="Tap to switch icon"
              >
                <lucide-icon [name]="icon()" />
              </button>
              <div class="sub-preview-inputs">
                <input
                  type="text"
                  maxlength="60"
                  class="sub-preview-name"
                  [class.invalid]="touched() && !name().trim()"
                  [value]="name()"
                  (input)="onNameInput($event)"
                  placeholder="Subscription name *"
                  aria-label="Subscription name"
                  title="Tap to type subscription name"
                />
                <input
                  type="text"
                  maxlength="40"
                  class="sub-preview-cat"
                  [value]="category()"
                  (input)="onCategoryInput($event)"
                  placeholder="Category (e.g. AI, Audio, Fitness)"
                  aria-label="Subscription category"
                  title="Tap to type category"
                />
              </div>
            </div>

            <button
              type="button"
              class="sub-theme-btn"
              (click)="cycleTheme()"
              [attr.aria-label]="'Change subscription color: ' + currentThemeTitle()"
              [title]="'Theme: ' + currentThemeTitle() + ' — tap to switch'"
            >
              <lucide-icon name="palette" />
            </button>
          </div>

          <div class="sub-preview-foot">
            <div class="sub-preview-price">
              <strong>{{ previewAmount() }}</strong>
            </div>

            <button
              type="button"
              class="sub-cycle-pill"
              (click)="cycleBillingCycle()"
              [attr.aria-label]="'Change billing cycle: ' + billingCycleLabel()"
              title="Tap to switch billing cycle"
            >
              <lucide-icon name="repeat" />
              <span>{{ billingCycleLabel() }}</span>
            </button>
          </div>
        </div>

        @if (touched() && !name().trim()) {
          <p class="sub-preview-error">Subscription name is required on the card above.</p>
        }
      </div>

      <div class="form-grid">
        <div class="full">
          <app-amount-field
            [value]="amount()"
            [invalid]="touched() && !amountValid()"
            (valueChange)="amount.set($event)"
          />
        </div>

        <div class="full date-pair">
          <app-date-field
            label="Start date"
            placeholder="Start"
            [value]="startDate()"
            [invalid]="touched() && !startDate()"
            (valueChange)="startDate.set($event)"
          />
          <app-date-field
            label="Expiry date"
            placeholder="Expiry"
            [value]="endDate()"
            [invalid]="touched() && !endDateValid()"
            (valueChange)="endDate.set($event)"
          />
        </div>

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
      .sub-preview-wrap {
        margin-bottom: 14px;
      }
      .sub-preview-top {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
      }
      .sub-preview-hint {
        font-size: 11px;
        color: var(--app-ink-subtle);
      }
      .sub-preview-card {
        position: relative;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 158px;
        overflow: hidden;
        padding: 16px 18px;
        border-radius: var(--app-radius-lg);
        background: linear-gradient(135deg, #475569 0%, #0f172a 100%);
        color: #fff;
        box-shadow: 0 12px 24px rgba(15, 17, 20, 0.16);
        transition: background 0.25s ease;
      }
      .sub-preview-card[data-theme='mint'] {
        background: linear-gradient(135deg, #10a37f 0%, #054e3b 100%);
      }
      .sub-preview-card[data-theme='neon'] {
        background: linear-gradient(135deg, #1db954 0%, #0b5e28 100%);
      }
      .sub-preview-card[data-theme='rose'] {
        background: linear-gradient(135deg, #fc3c44 0%, #8b004f 100%);
      }
      .sub-preview-card[data-theme='amber'] {
        background: linear-gradient(135deg, #ff6b35 0%, #b43403 100%);
      }
      .sub-preview-card[data-theme='scarlet'] {
        background: linear-gradient(135deg, #e50914 0%, #7f0007 100%);
      }
      .sub-preview-card[data-theme='slate'] {
        background: linear-gradient(135deg, #475569 0%, #0f172a 100%);
      }
      .sub-preview-card[data-theme='violet'] {
        background: linear-gradient(135deg, #6366f1 0%, #312e81 100%);
      }
      .sub-preview-card::before {
        content: '';
        position: absolute;
        top: -55%;
        right: -25%;
        width: 80%;
        height: 150%;
        background: radial-gradient(circle, rgba(255, 255, 255, 0.16) 0%, transparent 65%);
        pointer-events: none;
      }
      .sub-preview-head {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .sub-preview-identity {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        flex: 1;
        min-width: 0;
      }
      .sub-preview-icon {
        display: grid;
        place-items: center;
        width: 38px;
        height: 38px;
        flex: 0 0 auto;
        padding: 0;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.16);
        backdrop-filter: blur(6px);
        color: #fff;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          transform 140ms ease;
      }
      .sub-preview-icon lucide-icon {
        width: 19px;
        height: 19px;
      }
      .sub-preview-icon:hover {
        background: rgba(255, 255, 255, 0.28);
      }
      .sub-preview-icon:active {
        transform: scale(0.92);
      }
      .sub-preview-icon:focus-visible {
        outline: 2px solid #fff;
        outline-offset: 2px;
      }
      .sub-preview-inputs {
        display: flex;
        flex-direction: column;
        gap: 5px;
        flex: 1;
        min-width: 0;
      }
      .sub-preview-name,
      .sub-preview-cat {
        width: 100%;
        min-width: 0;
        border: 1px solid rgba(255, 255, 255, 0.24);
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
        font: inherit;
        outline: none;
        transition:
          background-color 140ms ease,
          border-color 140ms ease;
      }
      .sub-preview-name {
        padding: 3px 8px;
        font-size: 15px;
        font-weight: 700;
      }
      .sub-preview-cat {
        padding: 2px 8px;
        font-size: 12px;
        font-weight: 500;
        color: rgba(255, 255, 255, 0.92);
      }
      .sub-preview-name::placeholder,
      .sub-preview-cat::placeholder {
        color: rgba(255, 255, 255, 0.56);
        font-weight: 400;
      }
      .sub-preview-name:hover,
      .sub-preview-name:focus,
      .sub-preview-cat:hover,
      .sub-preview-cat:focus {
        background: rgba(255, 255, 255, 0.22);
        border-color: rgba(255, 255, 255, 0.78);
      }
      .sub-preview-name.invalid {
        border-color: #fca5a5;
        background: rgba(239, 68, 68, 0.25);
      }
      .sub-theme-btn {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        flex: 0 0 auto;
        padding: 0;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.16);
        backdrop-filter: blur(6px);
        color: #fff;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          transform 140ms ease;
      }
      .sub-theme-btn lucide-icon {
        width: 15px;
        height: 15px;
      }
      .sub-theme-btn:hover {
        background: rgba(255, 255, 255, 0.28);
      }
      .sub-theme-btn:active {
        transform: scale(0.92);
      }
      .sub-theme-btn:focus-visible {
        outline: 2px solid #fff;
        outline-offset: 2px;
      }
      .sub-preview-foot {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 10px;
        margin-top: 16px;
      }
      .sub-preview-price strong {
        display: block;
        color: #fff;
        font-size: 24px;
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.03em;
      }
      .sub-cycle-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 11px;
        border: 1px solid rgba(255, 255, 255, 0.3);
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.18);
        backdrop-filter: blur(6px);
        color: #fff;
        font: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          transform 140ms ease;
      }
      .sub-cycle-pill lucide-icon {
        width: 13px;
        height: 13px;
      }
      .sub-cycle-pill:hover {
        background: rgba(255, 255, 255, 0.28);
      }
      .sub-cycle-pill:active {
        transform: scale(0.95);
      }
      .sub-cycle-pill:focus-visible {
        outline: 2px solid #fff;
        outline-offset: 2px;
      }
      .sub-preview-error {
        margin: 6px 2px 0;
        color: var(--app-negative);
        font-size: 12px;
        font-weight: 500;
      }
      .date-pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }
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

  private readonly defaultAccountId = (() => {
    const existing = this.data.subscription?.payment_account_id;
    if (existing) return existing;
    const accounts = this.bankAccountsService.bankAccounts();
    return accounts.find((a) => a.is_primary)?.id ?? accounts[0]?.id ?? null;
  })();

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
  readonly paymentAccountId = signal<string | null>(this.defaultAccountId);
  readonly status: SubscriptionStatus = this.data.subscription?.status ?? 'active';

  readonly theme = signal<SubscriptionTheme>(
    this.data.subscription?.theme ?? detectSubscriptionTheme(this.name(), this.category()),
  );
  readonly userSelectedTheme = signal(!!this.data.subscription?.theme);

  readonly icon = signal<string>(extractStoredIcon(this.data.subscription?.notes) ?? 'repeat');

  readonly themeOptions = SUBSCRIPTION_THEMES;
  readonly billingCycles: Array<{ value: SubscriptionBillingCycle; label: string }> = [
    { value: 'weekly', label: 'Weekly' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'quarterly', label: 'Quarterly' },
    { value: 'yearly', label: 'Yearly' },
  ];

  readonly currentThemeTitle = computed(() => {
    const active = this.theme();
    const found = SUBSCRIPTION_THEMES.find((item) => item.id === active);
    return found ? `${found.name} (${found.subtitle})` : 'Custom';
  });

  readonly billingCycleLabel = computed(
    () => this.billingCycles.find((c) => c.value === this.billingCycle())?.label ?? 'Monthly',
  );

  readonly previewAmount = computed(() => formatInr(Number(this.amount() ?? 0)));

  readonly accountOptions = () =>
    this.bankAccountsService.bankAccounts().map<SelectOption<string>>((account) => ({
      value: account.id,
      label: account.is_primary
        ? `${account.bank_name} · ${account.account_name} ★`
        : `${account.bank_name} · ${account.account_name}`,
      icon: account.card_type === 'credit' ? 'credit-card' : 'landmark',
    }));

  onNameInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.name.set(val);
    if (!this.userSelectedTheme()) {
      this.theme.set(detectSubscriptionTheme(val, this.category()));
    }
  }

  onCategoryInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.category.set(val);
    if (!this.userSelectedTheme()) {
      this.theme.set(detectSubscriptionTheme(this.name(), val));
    }
  }

  cycleIcon(): void {
    const idx = SUBSCRIPTION_ICONS.indexOf(this.icon());
    this.icon.set(SUBSCRIPTION_ICONS[(idx + 1) % SUBSCRIPTION_ICONS.length]);
  }

  cycleTheme(): void {
    this.userSelectedTheme.set(true);
    const idx = this.themeOptions.findIndex((t) => t.id === this.theme());
    this.theme.set(this.themeOptions[(idx + 1) % this.themeOptions.length].id);
  }

  cycleBillingCycle(): void {
    const idx = this.billingCycles.findIndex((c) => c.value === this.billingCycle());
    this.billingCycle.set(this.billingCycles[(idx + 1) % this.billingCycles.length].value);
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
      status: this.status,
      theme: this.theme(),
      cancelled_on: this.data.subscription?.cancelled_on ?? null,
      notes: `icon:${this.icon()}`,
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
