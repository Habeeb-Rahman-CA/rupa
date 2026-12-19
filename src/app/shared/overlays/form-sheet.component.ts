import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';

import { PaymentMode } from '@core/models/domain.models';
import { ToastService } from '@core/ui/toast.service';
import { getErrorMessage } from '../utils/error-utils';
import { withSubmit } from '../utils/with-submit';
import { AmountFieldComponent } from '../forms/amount-field.component';
import { AppNoticeComponent, NoticeType } from '../ui/app-notice.component';
import { DateFieldComponent } from '../forms/date-field.component';
import { IconPickerFieldComponent, IconPickerOption } from '../forms/icon-picker-field.component';
import { OverlayShellComponent } from './overlay-shell.component';
import { PaymentModeFieldComponent } from '../forms/payment-mode-field.component';
import { PersonPickerFieldComponent } from '../forms/person-picker-field.component';
import { RadioFieldComponent, RadioOption } from '../forms/radio-field.component';
import { SegmentedFieldComponent, SegmentedOption } from '../forms/segmented-field.component';
import { SelectFieldComponent, SelectOption } from '../forms/select-field.component';
import { TextFieldComponent } from '../forms/text-field.component';

export type FormValues = Record<string, unknown>;
export type DynamicValue<T> = T | ((values: FormValues) => T);

interface BaseField {
  when?: (values: FormValues) => boolean;
}

export interface AmountSheetField extends BaseField {
  type: 'amount';
  key: string;
  label?: string;
  placeholder?: string;
  leadIcon?: string;
  max?: DynamicValue<number | null>;
  hint?: DynamicValue<string | null | undefined>;
  invalid?: (values: FormValues) => boolean;
  autofocus?: boolean;
  submitOnEnter?: boolean;
}

export interface TextSheetField extends BaseField {
  type: 'text';
  key: string;
  label?: string;
  placeholder?: string;
  maxlength?: number;
  leadIcon?: string;
  autocomplete?: string;
  autofocus?: boolean;
  submitOnEnter?: boolean;
}

export interface SelectSheetField extends BaseField {
  type: 'select';
  key: string;
  label?: string;
  placeholder?: string;
  options: DynamicValue<SelectOption<string>[]>;
  invalid?: (values: FormValues) => boolean;
}

export interface DateSheetField extends BaseField {
  type: 'date';
  key: string;
  label?: string;
  placeholder?: string;
  invalid?: (values: FormValues) => boolean;
}

export interface SegmentedSheetField extends BaseField {
  type: 'segmented';
  key: string;
  label?: string;
  options: DynamicValue<SegmentedOption<string>[]>;
  disabled?: boolean;
}

export interface RadioSheetField extends BaseField {
  type: 'radio';
  key: string;
  label?: string;
  options: DynamicValue<RadioOption<string>[]>;
  inline?: boolean;
  disabled?: boolean;
}

export interface IconPickerSheetField extends BaseField {
  type: 'icon-picker';
  key: string;
  label?: string;
  options: DynamicValue<readonly IconPickerOption[]>;
}

export interface PaymentModeSheetField extends BaseField {
  type: 'payment-mode';
  modeKey: string;
  bankAccountKey: string;
  label?: string;
  placeholder?: string;
  invalid?: (values: FormValues) => boolean;
  autoSelectPrimary?: boolean;
}

export interface PersonPickerSheetField extends BaseField {
  type: 'person-picker';
  personKey: string;
  newPersonKey: string;
  label?: string;
  placeholder?: string;
  excludeIds?: DynamicValue<ReadonlySet<string> | null>;
}

export interface NoticeSheetField extends BaseField {
  type: 'notice';
  noticeType: NoticeType;
  icon?: string;
  message: DynamicValue<string | null>;
}

export interface HintSheetField extends BaseField {
  type: 'hint';
  tone?: 'plain' | 'surface' | 'accent';
  text: DynamicValue<string>;
}

export interface DirectionArrowSheetField extends BaseField {
  type: 'direction-arrow';
}

export interface InfoCardSheetField extends BaseField {
  type: 'info-card';
  icon: string;
  label: string;
  title: string;
  caption?: string;
}

export interface BalanceChipSheetField extends BaseField {
  type: 'balance-chip';
  icon?: string;
  label: string;
  value: DynamicValue<string>;
}

export interface SummaryRowSheetField extends BaseField {
  type: 'summary-row';
  leftLabel: string;
  leftValue: DynamicValue<string>;
  rightLabel: string;
  rightValue: DynamicValue<string>;
}

export interface ActionNoticeSheetField extends BaseField {
  type: 'action-notice';
  icon?: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
}

export type FormSheetField =
  | AmountSheetField
  | TextSheetField
  | SelectSheetField
  | DateSheetField
  | SegmentedSheetField
  | RadioSheetField
  | IconPickerSheetField
  | PaymentModeSheetField
  | PersonPickerSheetField
  | NoticeSheetField
  | HintSheetField
  | DirectionArrowSheetField
  | InfoCardSheetField
  | BalanceChipSheetField
  | SummaryRowSheetField
  | ActionNoticeSheetField;

export interface FormSheetConfig {
  title: DynamicValue<string>;
  subtitle?: DynamicValue<string | null>;
  icon?: string;
  headerToggle?: {
    key: string;
    options: DynamicValue<SegmentedOption<string>[]>;
  };
  initialValues: FormValues;
  fields: FormSheetField[];
  primaryLabel: DynamicValue<string>;
  canSave: (values: FormValues) => boolean;
  onSubmit: (values: FormValues) => Promise<void>;
  /** Where to show submission errors: `'toast'` (default) or `'inline'`. */
  errorDisplay?: 'toast' | 'inline';
  errorFallback?: string;
}

/**
 * Single config-driven bottom sheet component that renders any structured form
 * sheet (opening balance, transfers, debts, money held, wallet transactions,
 * and future sheets) using `<app-overlay-shell mode="sheet">` and the shared
 * form building blocks.
 */
@Component({
  selector: 'app-form-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LucideAngularModule,
    OverlayShellComponent,
    AmountFieldComponent,
    TextFieldComponent,
    SelectFieldComponent,
    DateFieldComponent,
    SegmentedFieldComponent,
    RadioFieldComponent,
    IconPickerFieldComponent,
    PaymentModeFieldComponent,
    PersonPickerFieldComponent,
    AppNoticeComponent,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      [icon]="config.icon ?? null"
      [title]="resolvedTitle()"
      [subtitle]="resolvedSubtitle()"
      [primaryLabel]="resolvedPrimaryLabel()"
      [loading]="submitting()"
      [primaryDisabled]="!canSave()"
      (cancelClick)="close()"
      (primaryClick)="save()"
    >
      @if (config.headerToggle; as toggle) {
        <app-segmented-field
          overlay-header-extra
          [compact]="true"
          [options]="resolve(toggle.options)"
          [value]="stringVal(toggle.key)"
          (valueChange)="setVal(toggle.key, $event)"
        />
      }

      @for (field of config.fields; track $index) {
        @if (!field.when || field.when(values())) {
          @switch (field.type) {
            @case ('amount') {
              <app-amount-field
                [label]="field.label ?? 'Amount'"
                [placeholder]="field.placeholder ?? '0.00'"
                [leadIcon]="field.leadIcon ?? null"
                [max]="field.max !== undefined ? resolve(field.max) : null"
                [hint]="field.hint !== undefined ? resolve(field.hint) : null"
                [invalid]="touched() && !!field.invalid?.(values())"
                [autofocus]="!!field.autofocus"
                [value]="numberVal(field.key)"
                (valueChange)="setVal(field.key, $event)"
                (enter)="field.submitOnEnter !== false && save()"
              />
            }
            @case ('text') {
              <app-text-field
                [label]="field.label ?? ''"
                [placeholder]="field.placeholder ?? ''"
                [maxlength]="field.maxlength ?? null"
                [leadIcon]="field.leadIcon ?? null"
                [autocomplete]="field.autocomplete ?? 'off'"
                [autofocus]="!!field.autofocus"
                [value]="stringVal(field.key)"
                (valueChange)="setVal(field.key, $any($event) ?? '')"
                (enter)="field.submitOnEnter && save()"
              />
            }
            @case ('select') {
              <app-select-field
                [label]="field.label ?? ''"
                [placeholder]="field.placeholder ?? 'Choose'"
                [options]="resolve(field.options)"
                [value]="stringOrNullVal(field.key)"
                [invalid]="touched() && !!field.invalid?.(values())"
                (valueChange)="setVal(field.key, $any($event))"
              />
            }
            @case ('date') {
              <app-date-field
                [label]="field.label ?? 'Date'"
                [placeholder]="field.placeholder ?? 'Choose date'"
                [value]="dateVal(field.key)"
                [invalid]="touched() && !!field.invalid?.(values())"
                (valueChange)="setVal(field.key, $event)"
              />
            }
            @case ('segmented') {
              <app-segmented-field
                [label]="field.label ?? null"
                [options]="resolve(field.options)"
                [value]="stringVal(field.key)"
                [disabled]="!!field.disabled"
                (valueChange)="setVal(field.key, $event)"
              />
            }
            @case ('radio') {
              <app-radio-field
                [label]="field.label ?? null"
                [options]="resolve(field.options)"
                [value]="stringVal(field.key)"
                [inline]="!!field.inline"
                [disabled]="!!field.disabled"
                (valueChange)="setVal(field.key, $event)"
              />
            }
            @case ('icon-picker') {
              <app-icon-picker-field
                [label]="field.label ?? null"
                [options]="resolve(field.options)"
                [value]="stringOrNullVal(field.key)"
                (valueChange)="setVal(field.key, $event)"
              />
            }
            @case ('payment-mode') {
              <app-payment-mode-field
                [label]="field.label ?? 'Payment Mode'"
                [placeholder]="field.placeholder ?? 'Select account'"
                [invalid]="touched() && !!field.invalid?.(values())"
                [autoSelectPrimary]="field.autoSelectPrimary ?? true"
                [mode]="paymentModeVal(field.modeKey)"
                (modeChange)="setVal(field.modeKey, $event)"
                [bankAccountId]="stringOrNullVal(field.bankAccountKey)"
                (bankAccountIdChange)="setVal(field.bankAccountKey, $event)"
                (addAccount)="openBankAccounts()"
              />
            }
            @case ('person-picker') {
              <app-person-picker-field
                [label]="field.label ?? 'Person'"
                [placeholder]="field.placeholder ?? 'Pick or add'"
                [excludeIds]="field.excludeIds !== undefined ? resolve(field.excludeIds) : null"
                [personId]="stringOrNullVal(field.personKey)"
                (personIdChange)="setVal(field.personKey, $event)"
                [newPersonName]="stringVal(field.newPersonKey)"
                (newPersonNameChange)="setVal(field.newPersonKey, $event)"
                (enter)="save()"
              />
            }
            @case ('notice') {
              @if (resolve(field.message); as msg) {
                <app-notice [type]="field.noticeType" [icon]="field.icon ?? null" [message]="msg" />
              }
            }
            @case ('hint') {
              <div class="sheet-hint" [attr.data-tone]="field.tone ?? 'plain'">
                {{ resolve(field.text) }}
              </div>
            }
            @case ('direction-arrow') {
              <div class="direction-marker" aria-hidden="true">
                <lucide-icon name="arrow-down" />
              </div>
            }
            @case ('info-card') {
              <div class="info-card">
                <div class="info-card__icon"><lucide-icon [name]="field.icon" /></div>
                <div>
                  <span class="info-card__label">{{ field.label }}</span>
                  <strong>{{ field.title }}</strong>
                  @if (field.caption) {
                    <small>{{ field.caption }}</small>
                  }
                </div>
              </div>
            }
            @case ('balance-chip') {
              <div class="balance-chip">
                @if (field.icon) {
                  <lucide-icon [name]="field.icon" />
                }
                <span>{{ field.label }}</span>
                <strong>{{ resolve(field.value) }}</strong>
              </div>
            }
            @case ('summary-row') {
              <div class="summary-row">
                <div>
                  <span class="micro-label">{{ field.leftLabel }}</span>
                  <strong>{{ resolve(field.leftValue) }}</strong>
                </div>
                <div>
                  <span class="micro-label">{{ field.rightLabel }}</span>
                  <strong>{{ resolve(field.rightValue) }}</strong>
                </div>
              </div>
            }
            @case ('action-notice') {
              <div class="action-notice">
                @if (field.icon) {
                  <lucide-icon [name]="field.icon" />
                }
                <span>{{ field.message }}</span>
                <button
                  type="button"
                  class="action-notice__btn"
                  (click)="runAction(field.onAction)"
                >
                  {{ field.actionLabel }}
                </button>
              </div>
            }
          }
        }
      }

      @if (errorMessage()) {
        <app-notice type="error" icon="alert-circle" [message]="errorMessage()" />
      }
    </app-overlay-shell>
  `,
  styles: [
    `
      .sheet-hint {
        font-size: 12px;
        color: var(--app-ink-muted);
        line-height: 1.35;
      }
      .sheet-hint[data-tone='surface'] {
        background: var(--app-bg-hover);
        padding: 10px 12px;
        border-radius: 8px;
      }
      .sheet-hint[data-tone='accent'] {
        padding: 10px 12px;
        border-radius: var(--app-radius-md);
        background: var(--app-accent-soft);
        font-size: 13px;
        color: var(--app-ink);
      }
      .direction-marker {
        display: flex;
        justify-content: center;
        height: 0;
        position: relative;
        z-index: 1;
        color: var(--app-accent);
      }
      .direction-marker lucide-icon {
        width: 16px;
        height: 16px;
        padding: 3px;
        box-sizing: content-box;
        border-radius: 999px;
        background: var(--app-surface);
        border: 1px solid var(--app-hairline);
      }
      .info-card {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 12px;
        border: 1px solid var(--app-hairline);
        border-radius: 13px;
        background: var(--app-input-bg);
      }
      .info-card__icon {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        flex: 0 0 auto;
        border-radius: 10px;
        background: var(--app-surface);
        color: var(--app-accent);
        box-shadow: var(--app-shadow-sm);
      }
      .info-card__icon lucide-icon {
        width: 16px;
        height: 16px;
      }
      .info-card__label {
        display: block;
        margin-bottom: 2px;
        color: var(--app-ink-muted);
        font-size: 10px;
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      .info-card strong {
        display: block;
        color: var(--app-ink);
        font-size: 13px;
      }
      .info-card small {
        display: block;
        margin-top: 2px;
        color: var(--app-ink-muted);
        font-size: 11px;
      }
      .balance-chip {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 11px 12px;
        border: 1px solid var(--app-hairline);
        border-radius: 13px;
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
        font-size: 12px;
        font-weight: 600;
      }
      .balance-chip lucide-icon {
        width: 16px;
        height: 16px;
        color: var(--app-accent);
      }
      .balance-chip strong {
        margin-left: auto;
        color: var(--app-ink);
        font-size: 15px;
        font-variant-numeric: tabular-nums;
      }
      .summary-row {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 12px 14px;
        border-radius: 14px;
        background: var(--app-accent-soft);
      }
      .summary-row div {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .summary-row div:last-child {
        text-align: right;
      }
      .summary-row strong {
        font-size: 14px;
        font-variant-numeric: tabular-nums;
      }
      .action-notice {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 11px 12px;
        border: 1px dashed var(--app-hairline);
        border-radius: 13px;
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .action-notice lucide-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 auto;
      }
      .action-notice__btn {
        margin-left: auto;
        border: 0;
        background: transparent;
        color: var(--app-accent);
        cursor: pointer;
        font: inherit;
        font-size: 12px;
        font-weight: 700;
      }
    `,
  ],
})
export class FormSheetComponent {
  readonly config = inject<FormSheetConfig>(MAT_BOTTOM_SHEET_DATA);
  private readonly ref = inject(MatBottomSheetRef<FormSheetComponent>);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly values = signal<FormValues>({ ...this.config.initialValues });
  readonly submitting = signal(false);
  readonly touched = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly resolvedTitle = computed(() => this.resolve(this.config.title));
  readonly resolvedSubtitle = computed(() =>
    this.config.subtitle !== undefined ? this.resolve(this.config.subtitle) : null,
  );
  readonly resolvedPrimaryLabel = computed(() => this.resolve(this.config.primaryLabel));
  readonly canSave = computed(() => this.config.canSave(this.values()));

  resolve<T>(val: DynamicValue<T>): T {
    return typeof val === 'function' ? (val as (v: FormValues) => T)(this.values()) : val;
  }

  setVal(key: string, value: unknown): void {
    this.values.update((prev) => ({ ...prev, [key]: value }));
  }

  stringVal(key: string): string {
    const v = this.values()[key];
    return typeof v === 'string' ? v : '';
  }

  stringOrNullVal(key: string): string | null {
    const v = this.values()[key];
    return typeof v === 'string' ? v : null;
  }

  numberVal(key: string): number | null {
    const v = this.values()[key];
    return typeof v === 'number' ? v : null;
  }

  dateVal(key: string): Date | null {
    const v = this.values()[key];
    return v instanceof Date ? v : null;
  }

  paymentModeVal(key: string): PaymentMode {
    return this.values()[key] === 'bank' ? 'bank' : 'cash';
  }

  async save(): Promise<void> {
    this.touched.set(true);
    this.errorMessage.set(null);
    if (!this.canSave() || this.submitting()) return;
    await withSubmit(
      this.submitting,
      async () => {
        await this.config.onSubmit(this.values());
        this.ref.dismiss({ saved: true });
      },
      (err) => {
        const fallback = this.config.errorFallback ?? 'Couldn’t save — please try again.';
        if (this.config.errorDisplay === 'inline') {
          this.errorMessage.set(getErrorMessage(err, fallback));
        } else {
          this.toast.error(err, fallback);
        }
      },
    );
  }

  close(): void {
    this.ref.dismiss();
  }

  openBankAccounts(): void {
    this.ref.dismiss();
    void this.router.navigate(['/bank-accounts']);
  }

  runAction(fn: () => void): void {
    this.ref.dismiss();
    fn();
  }
}
