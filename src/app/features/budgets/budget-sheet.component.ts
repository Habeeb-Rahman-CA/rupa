import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatMenuModule } from '@angular/material/menu';
import { LucideAngularModule } from 'lucide-angular';

import { Budget } from '@core/models/domain.models';
import {
  BudgetsService,
  BudgetInput,
  CategoryChangeConfirmationRequired,
} from '@core/data/budgets.service';
import { CategoriesService } from '@core/data/categories.service';
import { DateFieldComponent } from '@shared/forms/date-field.component';
import { SelectFieldComponent, SelectOption } from '@shared/forms/select-field.component';
import { TextFieldComponent } from '@shared/forms/text-field.component';
import { AmountFieldComponent } from '@shared/forms/amount-field.component';
import { OverlayShellComponent } from '@shared/overlays/overlay-shell.component';
import { BUDGET_THRESHOLDS, periodRange } from '@shared/utils/budget-utils';
import { parseIsoDateLocal, toIsoDate } from '@shared/utils/date-utils';
import { roundCurrency } from '@shared/utils/currency-utils';
import { openConfirm } from '@shared/overlays/confirm-dialog.component';
import { iconFor } from '@shared/utils/category-utils';
import { withSubmit } from '@shared/utils/with-submit';
import { ToastService } from '@core/ui/toast.service';

export interface BudgetDialogData {
  budget?: Budget;
}

type Scope = 'overall' | 'category';

const PERIOD_CYCLE: readonly Budget['period'][] = ['weekly', 'monthly', 'yearly', 'custom'];

/**
 * Add/edit sheet for a spending limit. The period bounds are derived from
 * the period + start date (weekly/monthly/yearly) or picked directly for
 * custom ranges; `BudgetsService` owns persistence and roll-over.
 */
@Component({
  selector: 'app-budget-sheet',
  standalone: true,
  imports: [
    DatePipe,
    MatMenuModule,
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
      [icon]="isEdit ? 'pencil' : 'gauge'"
      [title]="isEdit ? 'Edit Budget' : 'Add Budget'"
      subtitle="Set a spending limit."
      maxWidth="480px"
      [primaryLabel]="isEdit ? 'Save changes' : 'Add budget'"
      [loading]="submitting()"
      [primaryDisabled]="!canSave()"
      (cancelClick)="close()"
      (primaryClick)="save()"
    >
      <div class="form-grid">
        <!-- Row 1: Budget type + Period (compact tap-to-cycle buttons) -->
        <div class="full cycle-pair">
          <div class="field-group">
            <span class="ft-label">Budget type</span>
            <button
              type="button"
              class="cycle-btn"
              (click)="cycleScope()"
              aria-label="Switch budget type"
              title="Tap to switch between Overall and One category"
            >
              <lucide-icon [name]="scope() === 'overall' ? 'gauge' : 'layers-3'" />
              <span class="cycle-val">{{
                scope() === 'overall' ? 'Overall' : 'One category'
              }}</span>
              <lucide-icon name="refresh-cw" class="cycle-hint-icon" />
            </button>
          </div>

          <div class="field-group">
            <span class="ft-label">Period</span>
            <button
              type="button"
              class="cycle-btn"
              (click)="cyclePeriod()"
              aria-label="Switch budget period"
              title="Tap to switch period"
            >
              <lucide-icon name="calendar" />
              <span class="cycle-val">{{ periodLabel() }}</span>
              <lucide-icon name="refresh-cw" class="cycle-hint-icon" />
            </button>
          </div>
        </div>

        @if (scope() === 'category') {
          <div class="full cycle-pair">
            <app-select-field
              label="Category"
              placeholder="Choose category"
              [options]="expenseCategoryOptions()"
              [value]="categoryId()"
              [invalid]="touched() && !categoryId()"
              (valueChange)="categoryId.set($any($event))"
            />
            <app-text-field
              label="Name"
              placeholder="e.g. Food budget"
              leadIcon="tag"
              [value]="name()"
              (valueChange)="name.set($any($event) ?? '')"
            />
          </div>
        } @else {
          <div class="full">
            <app-text-field
              label="Name"
              placeholder="e.g. Food budget"
              leadIcon="tag"
              [value]="name()"
              (valueChange)="name.set($any($event) ?? '')"
            />
          </div>
        }

        <div [class.full]="period() === 'custom'">
          <app-amount-field
            label="Limit"
            [step]="1"
            [value]="amount()"
            [invalid]="touched() && !amountValid()"
            (valueChange)="amount.set($event)"
          />
        </div>

        @if (period() === 'custom') {
          <div class="full cycle-pair">
            <app-date-field
              label="Start date"
              placeholder="Start"
              [value]="startDate()"
              (valueChange)="startDate.set($event)"
            />
            <app-date-field
              label="End date"
              placeholder="End"
              [value]="endDate()"
              [invalid]="touched() && !endDateValid()"
              (valueChange)="endDate.set($event)"
            />
          </div>
        } @else {
          <div>
            <app-date-field
              label="Start date"
              [value]="startDate()"
              (valueChange)="startDate.set($event)"
            />
          </div>
        }

        @if (period() !== 'custom' && previewRange(); as range) {
          <p class="full range-hint">
            Period: {{ range.start | date: 'MMM d' }} – {{ range.end | date: 'MMM d, y' }}
          </p>
        }

        <!-- Row 2: Repeat + Notify me when spent -->
        <div class="full cycle-pair">
          <div class="field-group">
            <span class="ft-label">Repeat</span>
            <button
              type="button"
              class="cycle-btn"
              [class.active]="recurring()"
              (click)="recurring.set(!recurring())"
              aria-label="Toggle repeat"
              title="Tap to switch between One-time and Auto-repeat"
            >
              <lucide-icon name="repeat" />
              <span class="cycle-val">{{ recurring() ? 'Auto-repeat' : 'One-time' }}</span>
              <lucide-icon name="refresh-cw" class="cycle-hint-icon" />
            </button>
          </div>

          <div class="field-group">
            <span class="ft-label">Notify at</span>
            <button
              type="button"
              class="cycle-btn"
              [class.active]="thresholds().length > 0"
              [matMenuTriggerFor]="thresholdMenu"
              aria-label="Select notification milestones"
              title="Tap to pick spending alert milestones"
            >
              <lucide-icon name="bell" />
              <span class="cycle-val">{{ thresholdSummary() }}</span>
              <lucide-icon name="chevron-down" class="cycle-hint-icon" />
            </button>
          </div>
        </div>

        <mat-menu
          #thresholdMenu="matMenu"
          class="sf-select-panel sf-multi-panel"
          xPosition="before"
        >
          <div class="threshold-menu" (click)="$event.stopPropagation()">
            @for (t of thresholdChoices; track t) {
              <button
                type="button"
                mat-menu-item
                [class.selected]="hasThreshold(t)"
                (click)="toggleThreshold(t)"
              >
                <span class="sf-item-label">{{ t }}% spent</span>
                @if (hasThreshold(t)) {
                  <lucide-icon class="sf-check" name="check" aria-hidden="true" />
                }
              </button>
            }
          </div>
        </mat-menu>
      </div>
    </app-overlay-shell>
  `,
  styles: [
    `
      .cycle-pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }
      .cycle-btn {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        height: 48px;
        padding: 0 12px;
        border: 1px solid var(--app-hairline);
        border-radius: 14px;
        background: var(--app-input-bg);
        color: var(--app-ink);
        font: inherit;
        font-size: 13.5px;
        font-weight: 600;
        cursor: pointer;
        text-align: left;
        transition:
          background-color 140ms ease,
          border-color 140ms ease,
          transform 120ms ease;
      }
      .cycle-btn:hover {
        border-color: var(--app-ink-subtle);
      }
      .cycle-btn:active {
        transform: scale(0.98);
      }
      .cycle-btn.active {
        background: var(--app-accent-soft);
        border-color: var(--app-accent);
      }
      .cycle-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .cycle-btn > lucide-icon:first-child {
        width: 16px;
        height: 16px;
        color: var(--app-ink-muted);
        flex: 0 0 auto;
      }
      .cycle-btn.active > lucide-icon:first-child {
        color: var(--app-accent);
      }
      .cycle-val {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .cycle-hint-icon {
        width: 14px;
        height: 14px;
        color: var(--app-ink-subtle);
        flex: 0 0 auto;
      }
      .range-hint {
        margin: -4px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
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
  readonly thresholdChoices = [50, 75, 90, 100];

  readonly expenseCategoryOptions = signal<SelectOption<string>[]>([]);

  readonly periodLabel = computed(() => {
    const p = this.period();
    return p.charAt(0).toUpperCase() + p.slice(1);
  });

  readonly thresholdSummary = computed(() => {
    const list = [...this.thresholds()].sort((a, b) => a - b);
    if (list.length === 0) return 'Off';
    return list.map((t) => `${t}%`).join(', ');
  });

  constructor() {
    // Expense-kind categories only — savings are not spending.
    this.expenseCategoryOptions.set(
      this.categoriesService
        .categories()
        .filter((c) => c.kind === 'expense')
        .map((c) => ({ label: c.name, value: c.id, icon: iconFor(c.name, c.icon) })),
    );
  }

  cycleScope(): void {
    this.scope.set(this.scope() === 'overall' ? 'category' : 'overall');
  }

  cyclePeriod(): void {
    const idx = PERIOD_CYCLE.indexOf(this.period());
    const next = PERIOD_CYCLE[(idx + 1) % PERIOD_CYCLE.length];
    this.onPeriodChange(next);
  }

  hasThreshold(value: number): boolean {
    return this.thresholds().includes(value);
  }

  toggleThreshold(value: number): void {
    this.thresholds.update((curr) =>
      curr.includes(value)
        ? curr.filter((t) => t !== value)
        : [...curr, value].sort((a, b) => a - b),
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
