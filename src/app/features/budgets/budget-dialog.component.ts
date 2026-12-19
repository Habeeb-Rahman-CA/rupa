import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonToggleModule } from '@angular/material/button-toggle';

import { Budget } from '../../core/models/domain.models';
import {
  BudgetsService,
  BudgetInput,
  CategoryChangeConfirmationRequired,
} from '../../core/services/budgets.service';
import { CategoriesService } from '../../core/services/categories.service';
import { DateFieldComponent } from '../../shared/components/date-field.component';
import { SelectFieldComponent, SelectOption } from '../../shared/components/select-field.component';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { AmountFieldComponent } from '../../shared/components/amount-field.component';
import { OverlayShellComponent } from '../../shared/components/overlay-shell.component';
import { BUDGET_THRESHOLDS, periodRange } from '../../shared/utils/budget-utils';
import { parseIsoDateLocal } from '../../shared/utils/date-utils';
import { roundCurrency } from '../../shared/utils/currency-utils';
import { openConfirm } from '../../shared/components/confirm-dialog.component';
import { iconFor } from '../../shared/utils/category-utils';
import { withSubmit } from '../../shared/utils/with-submit';
import { ToastService } from '../../core/ui/toast.service';
import { toIsoDate } from '../../shared/utils/date-utils';

export interface BudgetDialogData {
  budget?: Budget;
}

type Scope = 'overall' | 'category';

/**
 * Add/edit dialog for a spending limit. The period bounds are derived from
 * the period + start date (weekly/monthly/yearly) or picked directly for
 * custom ranges; `BudgetsService` owns persistence and roll-over.
 */
@Component({
  selector: 'app-budget-dialog',
  standalone: true,
  imports: [
    DatePipe,
    MatButtonToggleModule,
    DateFieldComponent,
    SelectFieldComponent,
    TextFieldComponent,
    AmountFieldComponent,
    OverlayShellComponent,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      [icon]="isEdit ? 'pencil' : 'gauge'"
      [title]="isEdit ? 'Edit Budget' : 'Add Budget'"
      subtitle="Set a spending limit for all expenses or for one category."
      maxWidth="480px"
      [primaryLabel]="isEdit ? 'Save changes' : 'Add budget'"
      [loading]="submitting()"
      [primaryDisabled]="!canSave()"
      (cancelClick)="close()"
      (primaryClick)="save()"
    >
      <div class="form-grid">
        <div class="full field-group">
          <label class="ft-label">Budget type</label>
          <mat-button-toggle-group
            [value]="scope()"
            (change)="scope.set($event.value)"
            aria-label="Budget type"
            hideSingleSelectionIndicator
            class="wide-toggle"
          >
            <mat-button-toggle value="overall">Overall spending</mat-button-toggle>
            <mat-button-toggle value="category">One category</mat-button-toggle>
          </mat-button-toggle-group>
        </div>

        @if (scope() === 'category') {
          <div class="full">
            <app-select-field
              label="Category"
              placeholder="Choose an expense category"
              [options]="expenseCategoryOptions()"
              [value]="categoryId()"
              [invalid]="touched() && !categoryId()"
              (valueChange)="categoryId.set($any($event))"
            />
          </div>
        }

        <div class="full">
          <app-text-field
            label="Name"
            placeholder="e.g. Food budget"
            leadIcon="tag"
            [value]="name()"
            (valueChange)="name.set($any($event) ?? '')"
          />
        </div>

        <!-- Full-width so all four periods stay visible on every screen. -->
        <div class="full field-group">
          <label class="ft-label">Period</label>
          <mat-button-toggle-group
            [value]="period()"
            (change)="onPeriodChange($event.value)"
            aria-label="Budget period"
            hideSingleSelectionIndicator
            class="wide-toggle"
          >
            <mat-button-toggle value="weekly">Weekly</mat-button-toggle>
            <mat-button-toggle value="monthly">Monthly</mat-button-toggle>
            <mat-button-toggle value="yearly">Yearly</mat-button-toggle>
            <mat-button-toggle value="custom">Custom</mat-button-toggle>
          </mat-button-toggle-group>
        </div>

        <div>
          <app-amount-field
            label="Limit"
            [step]="1"
            [value]="amount()"
            [invalid]="touched() && !amountValid()"
            (valueChange)="amount.set($event)"
          />
        </div>

        <div>
          <app-date-field
            label="Start date"
            [value]="startDate()"
            (valueChange)="startDate.set($event)"
          />
        </div>

        @if (period() === 'custom') {
          <div>
            <app-date-field
              label="End date"
              [value]="endDate()"
              [invalid]="touched() && !endDateValid()"
              (valueChange)="endDate.set($event)"
            />
          </div>
        }

        @if (period() !== 'custom' && previewRange(); as range) {
          <p class="full range-hint">
            Period: {{ range.start | date: 'MMM d' }} – {{ range.end | date: 'MMM d, y' }}
          </p>
        }

        <div class="full field-group">
          <label class="ft-label">Repeat</label>
          <mat-button-toggle-group
            [value]="recurring()"
            (change)="recurring.set($event.value)"
            aria-label="Budget recurrence"
            hideSingleSelectionIndicator
            class="wide-toggle"
          >
            <mat-button-toggle [value]="false">One-time</mat-button-toggle>
            <mat-button-toggle [value]="true">Repeats automatically</mat-button-toggle>
          </mat-button-toggle-group>
          @if (recurring()) {
            <p class="hint">The next period's budget is created for you when this one ends.</p>
          }
        </div>

        <div class="full field-group">
          <label class="ft-label">Notify me when I've spent</label>
          <mat-button-toggle-group
            multiple
            [value]="thresholds()"
            (change)="thresholds.set($event.value)"
            aria-label="Alert thresholds"
            hideMultipleSelectionIndicator
            class="wide-toggle"
          >
            <mat-button-toggle [value]="50">50%</mat-button-toggle>
            <mat-button-toggle [value]="75">75%</mat-button-toggle>
            <mat-button-toggle [value]="90">90%</mat-button-toggle>
            <mat-button-toggle [value]="100">100%</mat-button-toggle>
          </mat-button-toggle-group>
          <p class="hint">Push alerts at these milestones (any 0–100 %, needs notifications on).</p>
        </div>
      </div>
    </app-overlay-shell>
  `,
  styles: [
    `
      /* Same behaviour as the subscription dialog: fill the row, scroll only
         when a group genuinely cannot fit (very narrow phones). */
      .wide-toggle {
        width: 100%;
        display: flex;
        overflow-x: auto;
      }
      .wide-toggle mat-button-toggle {
        flex: 1 0 auto;
      }
      /* Swipe-to-scroll on very narrow phones, without the scrollbar strip
         (same treatment as the categories filter bar). */
      .wide-toggle {
        scrollbar-width: none;
      }
      .wide-toggle::-webkit-scrollbar {
        display: none;
      }
      .range-hint {
        margin: -4px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .hint {
        margin: 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.4;
      }

      @media (max-width: 540px) {
        /* Trim toggle padding so four options still fit on a phone.
           !important matches the global rule in styles.scss. */
        .wide-toggle ::ng-deep .mat-button-toggle-label-content {
          padding: 0 10px !important;
          font-size: 13px !important;
        }
      }
    `,
  ],
})
export class BudgetDialogComponent {
  private readonly ref = inject<MatBottomSheetRef<BudgetDialogComponent>>(MatBottomSheetRef);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly data = inject<BudgetDialogData>(MAT_BOTTOM_SHEET_DATA, { optional: true }) ?? {};
  private readonly budgetsService = inject(BudgetsService);
  private readonly categoriesService = inject(CategoriesService);

  readonly isEdit = !!this.data.budget;
  readonly submitting = signal(false);
  readonly touched = signal(false);

  readonly scope = signal<Scope>(this.data.budget?.category_id ? 'category' : 'overall');
  readonly categoryId = signal<string | null>(this.data.budget?.category_id ?? null);
  readonly name = signal(this.data.budget?.name ?? '');
  readonly amount = signal<number | null>(
    this.data.budget ? Number(this.data.budget.amount) : null,
  );
  readonly period = signal<Budget['period']>(this.data.budget?.period ?? 'monthly');
  readonly startDate = signal<Date | null>(
    this.data.budget ? parseIsoDateLocal(this.data.budget.start_date) : new Date(),
  );
  readonly endDate = signal<Date | null>(
    this.data.budget ? parseIsoDateLocal(this.data.budget.end_date) : null,
  );
  readonly recurring = signal(this.data.budget?.recurring ?? false);
  readonly thresholds = signal<number[]>(
    this.data.budget ? [...this.data.budget.thresholds] : [...BUDGET_THRESHOLDS],
  );

  readonly expenseCategoryOptions = signal<SelectOption<string>[]>([]);

  constructor() {
    // Expense-kind categories only — savings are not spending.
    this.expenseCategoryOptions.set(
      this.categoriesService
        .categories()
        .filter((c) => c.kind === 'expense')
        .map((c) => ({ label: c.name, value: c.id, icon: iconFor(c.name) })),
    );
  }

  /** Derived period bounds for weekly/monthly/yearly (null until picked). */
  previewRange(): { start: string; end: string } | null {
    const start = this.startDate();
    if (!start) return null;
    if (this.period() === 'custom') {
      const end = this.endDate();
      if (!end) return null;
      return { start: toIsoDate(start), end: toIsoDate(end) };
    }
    return periodRange(this.period(), toIsoDate(start));
  }

  onPeriodChange(period: Budget['period']): void {
    this.period.set(period);
    if (period !== 'custom' && !this.endDate()) {
      const range = this.previewRange();
      if (range) this.endDate.set(parseIsoDateLocal(range.end));
    }
  }

  toNumber(value: string | number | null): number | null {
    if (value === '' || value == null) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  amountValid(): boolean {
    const value = this.amount();
    return value !== null && value > 0;
  }

  endDateValid(): boolean {
    if (this.period() !== 'custom') return true;
    const start = this.startDate();
    const end = this.endDate();
    if (!start || !end) return false;
    return toIsoDate(end) >= toIsoDate(start);
  }

  canSave(): boolean {
    if (!this.amountValid()) return false;
    if (!this.startDate() || !this.endDateValid()) return false;
    if (this.scope() === 'category' && !this.categoryId()) return false;
    return true;
  }

  async save(): Promise<void> {
    this.touched.set(true);
    if (!this.canSave()) return;

    await withSubmit(
      this.submitting,
      async () => {
        const range = this.previewRange();
        if (!range) throw new Error('Pick a valid date range.');
        const categoryId = this.scope() === 'category' ? this.categoryId() : null;
        const input: BudgetInput = {
          name: this.name().trim() || this.autoName(categoryId),
          category_id: categoryId,
          amount: roundCurrency(Number(this.amount())),
          period: this.period(),
          start_date: range.start,
          end_date: range.end,
          recurring: this.recurring(),
          thresholds: [...BUDGET_THRESHOLDS]
            .filter((t) => this.thresholds().includes(t))
            .sort((a, b) => a - b),
        };

        if (this.isEdit) {
          try {
            await this.budgetsService.update(this.data.budget!.id, input);
          } catch (error: unknown) {
            if (error instanceof CategoryChangeConfirmationRequired) {
              const oldCat = this.categoriesService
                .categories()
                .find((c) => c.id === error.oldCategoryId);
              const newCat = this.categoriesService
                .categories()
                .find((c) => c.id === error.newCategoryId);
              const confirmed = await openConfirm(this.dialog, {
                title: 'Change budget category?',
                message: `This budget currently tracks ${oldCat ? oldCat.name : 'all spending'} and will now track ${newCat ? newCat.name : 'all spending'}. Its spending history will be recalculated for the new category.`,
                confirmLabel: 'Change category',
              });
              if (!confirmed) {
                return;
              }
              await this.budgetsService.update(this.data.budget!.id, input, {
                confirmCategoryChange: true,
              });
            } else {
              throw error;
            }
          }
          this.toast.success('Budget updated.');
        } else {
          await this.budgetsService.create(input);
          this.toast.success('Budget added.');
        }
        this.ref.dismiss({ saved: true });
      },
      (error) => {
        this.toast.error(error, 'Couldn’t save the budget.');
      },
    );
  }

  close(): void {
    this.ref.dismiss();
  }

  private autoName(categoryId: string | null): string {
    if (!categoryId) return 'Overall budget';
    const category = this.categoriesService.categories().find((c) => c.id === categoryId);
    return category ? `${category.name} budget` : 'Category budget';
  }
}
