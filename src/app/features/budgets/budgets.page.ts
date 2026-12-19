import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';

import { PageHeaderComponent } from '@shared/ui/page-header.component';
import { AppSectionHeadingComponent } from '@shared/ui/app-section-heading.component';
import { EmptyStateComponent } from '@shared/ui/empty-state.component';
import { IconActionButtonComponent } from '@shared/ui/icon-action-button.component';
import { LoadingStateComponent } from '@shared/ui/loading-state.component';
import { HistoryListComponent } from '@shared/lists/history-list.component';
import { SignedMoneyPipe } from '@shared/pipes/signed-money.pipe';
import { openConfirm } from '@shared/overlays/confirm-dialog.component';
import { BudgetDialogComponent } from './budget-sheet.component';
import { Budget, Category } from '@core/models/domain.models';
import { BudgetRow, BudgetsService } from '@core/data/budgets.service';
import { CategoriesService } from '@core/data/categories.service';
import { ApplicationFeaturesService } from '@core/platform/application-features.service';
import { colorFor, iconFor } from '@shared/utils/category-utils';

import { ToastService } from '@core/ui/toast.service';
import { OverlayService } from '@core/ui/overlay.service';

@Component({
  selector: 'app-budgets-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButtonModule,
    LucideAngularModule,
    PageHeaderComponent,
    AppSectionHeadingComponent,
    EmptyStateComponent,
    IconActionButtonComponent,
    LoadingStateComponent,
    HistoryListComponent,
    SignedMoneyPipe,
  ],
  template: `
    @if (budgetsEnabled()) {
      <app-page-header title="Budgets" subtitle="Spending limits for you and your categories">
        <button class="add-btn" type="button" (click)="openAdd()" aria-label="Add budget">
          <lucide-icon name="plus" />
        </button>
      </app-page-header>

      @if (isLoading() && rows().length === 0) {
        <app-loading-state label="Loading budgets…" />
      } @else if (rows().length === 0) {
        <app-empty-state
          icon="gauge"
          title="No budgets yet"
          message="Set a spending limit overall or for one expense category, then track how much of it you use."
        />
        <div class="empty-action">
          <button mat-flat-button color="primary" type="button" (click)="openAdd()">
            <lucide-icon name="plus" /> Add Budget
          </button>
        </div>
      } @else {
        @if (overview().overCount > 0) {
          <div class="over-banner" role="alert">
            <lucide-icon name="alert-circle" />
            <span>
              {{ overview().overCount }}
              {{ overview().overCount === 1 ? 'budget is' : 'budgets are' }} over the limit.
            </span>
          </div>
        }

        @if (activeRows().length > 0) {
          <section class="app-card budget-card" aria-label="Current budgets">
            <app-section-heading eyebrow="In progress" title="Current budgets">
              <span class="figure-pct" [attr.data-tone]="overview().tone">
                {{ overview().percent }}%
              </span>
            </app-section-heading>

            <div class="main-summary">
              <div class="main-summary-figures">
                <strong class="main-spent">{{ overview().spent | signedMoney }}</strong>
                <span class="main-limit">of {{ overview().limit | signedMoney }}</span>
              </div>

              <div class="progress-track">
                <div
                  class="progress-fill"
                  [attr.data-tone]="overview().tone"
                  [style.width.%]="barWidth(overview().percent)"
                ></div>
              </div>

              <div class="main-summary-foot">
                @if (overview().remaining >= 0) {
                  <span>{{ overview().remaining | signedMoney }} left to spend</span>
                } @else {
                  <span class="overspend-text">
                    <lucide-icon name="alert-circle" />
                    Overspent by {{ -overview().remaining | signedMoney }}
                  </span>
                }
                <span class="main-count">
                  {{ activeRows().length }} active budget{{ activeRows().length === 1 ? '' : 's' }}
                </span>
              </div>
            </div>

            <app-history-list
              heading="Budget entries"
              [count]="activeRows().length"
              [collapsible]="true"
            >
              @for (row of activeRows(); track row.budget.id) {
                <li class="budget-item" [class.over]="row.tone === 'over'">
                  <div class="item-head">
                    <div
                      class="item-icon"
                      [style.color]="itemIcon(row).color"
                      [style.background]="itemIcon(row).bg"
                    >
                      <lucide-icon [name]="itemIcon(row).name" />
                    </div>
                    <div class="item-title">
                      <span class="item-name">{{ row.budget.name }}</span>
                      <span class="item-meta">
                        {{ row.budget.start_date | date: 'MMM d' }} –
                        {{ row.budget.end_date | date: 'MMM d, y' }}
                        @if (row.budget.recurring) {
                          · repeats
                        }
                      </span>
                    </div>
                    <div class="item-actions">
                      <app-icon-action
                        icon="pencil"
                        ariaLabel="Edit budget"
                        (clicked)="openEdit(row.budget)"
                      />
                      <app-icon-action
                        icon="trash-2"
                        tone="danger"
                        ariaLabel="Delete budget"
                        (clicked)="confirmDelete(row.budget)"
                      />
                    </div>
                  </div>

                  <div class="item-figures">
                    <span class="figure-spent">{{ row.spent | signedMoney }}</span>
                    <span class="figure-limit">of {{ row.budget.amount | signedMoney }}</span>
                    <span class="figure-pct" [attr.data-tone]="row.tone">{{ row.percent }}%</span>
                  </div>

                  <div class="progress-track">
                    <div
                      class="progress-fill"
                      [attr.data-tone]="row.tone"
                      [style.width.%]="barWidth(row.percent)"
                    ></div>
                  </div>

                  <div class="item-foot">
                    @if (row.remaining >= 0) {
                      <span>{{ row.remaining | signedMoney }} left</span>
                    } @else {
                      <span class="overspend-text">
                        <lucide-icon name="alert-circle" />
                        Overspent by {{ -row.remaining | signedMoney }}
                      </span>
                    }
                    @if (row.tone === 'warning') {
                      <span class="warn-text">Getting close to the limit</span>
                    }
                  </div>
                </li>
              }
            </app-history-list>
          </section>
        }

        @if (upcomingRows().length > 0) {
          <section class="app-card budget-card" aria-label="Upcoming budgets">
            <app-section-heading eyebrow="Starting soon" title="Upcoming" icon="calendar" />

            @for (row of upcomingRows(); track row.budget.id) {
              <div class="budget-item">
                <div class="item-head">
                  <div
                    class="item-icon"
                    [style.color]="itemIcon(row).color"
                    [style.background]="itemIcon(row).bg"
                  >
                    <lucide-icon [name]="itemIcon(row).name" />
                  </div>
                  <div class="item-title">
                    <span class="item-name">{{ row.budget.name }}</span>
                    <span class="item-meta">
                      {{ row.budget.start_date | date: 'MMM d' }} –
                      {{ row.budget.end_date | date: 'MMM d, y' }}
                      @if (row.budget.recurring) {
                        · repeats
                      }
                    </span>
                  </div>
                  <div class="item-actions">
                    <app-icon-action
                      icon="pencil"
                      ariaLabel="Edit budget"
                      (clicked)="openEdit(row.budget)"
                    />
                    <app-icon-action
                      icon="trash-2"
                      tone="danger"
                      ariaLabel="Delete budget"
                      (clicked)="confirmDelete(row.budget)"
                    />
                  </div>
                </div>

                <div class="item-figures">
                  <span class="figure-spent">{{ row.spent | signedMoney }}</span>
                  <span class="figure-limit">of {{ row.budget.amount | signedMoney }}</span>
                  <span class="figure-pct" [attr.data-tone]="row.tone">{{ row.percent }}%</span>
                </div>

                <div class="progress-track">
                  <div
                    class="progress-fill"
                    [attr.data-tone]="row.tone"
                    [style.width.%]="barWidth(row.percent)"
                  ></div>
                </div>

                <div class="item-foot">
                  <span>{{ row.remaining | signedMoney }} left</span>
                </div>
              </div>
            }
          </section>
        }

        <!-- History --------------------------------------------------------- -->
        @if (historyRows().length > 0) {
          <section class="app-card budget-card" aria-label="Budget history">
            <app-section-heading eyebrow="Past periods" title="History" icon="clock" />

            @for (row of historyRows(); track row.budget.id) {
              <div class="history-row">
                <div class="history-copy">
                  <span class="history-name">{{ row.budget.name }}</span>
                  @if (successorFor(row.budget) && row.budget.recurring) {
                    <span class="history-rolled">
                      <lucide-icon name="refresh-cw" size="14" />
                      Rolled forward → {{ successorFor(row.budget)!.start_date | date: 'MMM d, y' }}
                    </span>
                  }
                  <span class="history-meta">
                    {{ row.budget.start_date | date: 'MMM d' }} –
                    {{ row.budget.end_date | date: 'MMM d, y' }}
                    · {{ row.spent | signedMoney }} of {{ row.budget.amount | signedMoney }}
                  </span>
                </div>
                <div class="history-end">
                  <span class="figure-pct" [attr.data-tone]="row.tone">{{ row.percent }}%</span>
                  <app-icon-action
                    icon="pencil"
                    ariaLabel="Edit budget"
                    (clicked)="openEdit(row.budget)"
                  />
                  <app-icon-action
                    icon="trash-2"
                    tone="danger"
                    ariaLabel="Delete budget"
                    (clicked)="confirmDelete(row.budget)"
                  />
                </div>
              </div>
            }
          </section>
        }
      }
    } @else {
      <app-empty-state
        icon="gauge"
        title="Budgets disabled"
        message="Budgets have been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      .budget-card {
        margin-bottom: 16px;
      }

      .over-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 11px 13px;
        margin-bottom: 16px;
        border-radius: 14px;
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font-size: 13px;
        font-weight: 600;
      }
      .over-banner lucide-icon {
        width: 17px;
        height: 17px;
        flex: 0 0 auto;
      }

      /* -------------------------------------------------------- main summary */
      .main-summary-figures {
        display: flex;
        align-items: baseline;
        gap: 7px;
        margin-bottom: 12px;
      }
      .main-spent {
        color: var(--app-ink);
        font-size: 26px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.02em;
      }
      .main-limit {
        color: var(--app-ink-muted);
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .main-summary-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 10px;
        color: var(--app-ink-muted);
        font-size: 12.5px;
      }
      .main-count {
        font-size: 11.5px;
        font-weight: 600;
        color: var(--app-ink-subtle);
      }
      .budget-item:first-child {
        border-top: 0;
        padding-top: 8px;
      }

      /* ------------------------------------------------------- progress bar */
      .progress-track {
        height: 8px;
        border-radius: 999px;
        background: var(--app-input-bg);
        overflow: hidden;
      }
      .progress-fill {
        height: 100%;
        border-radius: 999px;
        background: var(--app-accent);
        transition: width 0.35s ease;
      }
      .progress-fill[data-tone='warning'] {
        background: var(--app-warning, #f59e0b);
      }
      .progress-fill[data-tone='over'] {
        background: var(--app-negative);
      }

      /* -------------------------------------------------------- budget item */
      .budget-item {
        padding: 14px 0;
        border-top: 1px solid var(--app-hairline);
      }
      .section-heading + .budget-item {
        border-top: 0;
        padding-top: 0;
      }
      .budget-item:last-child {
        padding-bottom: 0;
      }

      .item-head {
        display: flex;
        align-items: center;
        gap: 11px;
      }
      .item-icon {
        display: grid;
        place-items: center;
        width: 38px;
        height: 38px;
        flex: 0 0 auto;
        border-radius: 12px;
      }
      .item-icon lucide-icon {
        width: 18px;
        height: 18px;
      }
      .item-title {
        min-width: 0;
        flex: 1 1 auto;
      }
      .item-name {
        display: block;
        color: var(--app-ink);
        font-size: 14px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .item-meta {
        display: block;
        margin-top: 2px;
        color: var(--app-ink-muted);
        font-size: 11.5px;
      }
      .item-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: 0 0 auto;
      }

      .item-figures {
        display: flex;
        align-items: baseline;
        gap: 7px;
        margin-top: 12px;
      }
      .figure-spent {
        color: var(--app-ink);
        font-size: 17px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .figure-limit {
        color: var(--app-ink-muted);
        font-size: 12.5px;
        font-variant-numeric: tabular-nums;
      }
      .figure-pct {
        margin-left: auto;
        padding: 2px 9px;
        border-radius: 999px;
        background: var(--app-accent-soft);
        color: var(--app-ink);
        font-size: 11.5px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .figure-pct[data-tone='warning'] {
        background: rgba(245, 158, 11, 0.15);
        color: var(--app-warning-dark, #b45309);
      }
      .figure-pct[data-tone='over'] {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }

      .budget-item .progress-track {
        margin-top: 10px;
      }

      .item-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 8px;
        color: var(--app-ink-muted);
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      .overspend-text {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: var(--app-negative);
        font-weight: 600;
      }
      .overspend-text lucide-icon {
        width: 14px;
        height: 14px;
      }
      .warn-text {
        color: #b45309;
        font-weight: 600;
      }

      /* ------------------------------------------------------------- history */
      .history-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 0;
        border-top: 1px solid var(--app-hairline);
      }
      .section-heading + .history-row {
        border-top: 0;
        padding-top: 0;
      }
      .history-row:last-child {
        padding-bottom: 0;
      }
      .history-copy {
        min-width: 0;
        flex: 1 1 auto;
      }
      .history-name {
        display: block;
        color: var(--app-ink);
        font-size: 13.5px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .history-meta {
        display: block;
        margin-top: 2px;
        color: var(--app-ink-muted);
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .history-rolled {
        display: flex;
        align-items: center;
        gap: 4px;
        margin-top: 4px;
        color: var(--app-accent);
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
      }
      .history-rolled lucide-icon {
        width: 12px;
        height: 12px;
        flex: 0 0 auto;
      }
      .history-end {
        display: flex;
        align-items: center;
        gap: 3px;
        flex: 0 0 auto;
      }
      .history-end .figure-pct {
        margin-left: 0;
      }

      /* ------------------------------------------------------- narrow screens */
      @media (max-width: 480px) {
        .item-head {
          align-items: flex-start;
        }
        /* Long amounts wrap instead of pushing the % pill off the card. */
        .item-figures {
          flex-wrap: wrap;
        }
      }
    `,
  ],
})
export class BudgetsPage {
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly overlays = inject(OverlayService);
  private readonly categoriesService = inject(CategoriesService);

  private readonly budgetsService = inject(BudgetsService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly budgetsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('BUDGETS'),
  );

  readonly rows = this.budgetsService.rows;
  readonly activeRows = this.budgetsService.activeRows;
  readonly upcomingRows = this.budgetsService.upcomingRows;
  readonly historyRows = this.budgetsService.historyRows;
  readonly overview = this.budgetsService.overview;
  readonly isLoading = this.budgetsService.isLoading;

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  barWidth(percent: number): number {
    return Math.min(Math.max(percent, 0), 100);
  }

  itemIcon(row: BudgetRow): { name: string; color: string; bg: string } {
    const category = this.categoryFor(row.budget);
    if (category) {
      const color = colorFor(category.name);
      return { name: iconFor(category.name, category.icon), color, bg: `${color}1f` };
    }
    return { name: 'wallet', color: 'var(--app-accent)', bg: 'var(--app-accent-soft)' };
  }

  openAdd(): void {
    this.overlays.openSheet(BudgetDialogComponent);
  }

  openEdit(budget: Budget): void {
    this.overlays.openSheet(BudgetDialogComponent, {
      data: { budget },
    });
  }

  async confirmDelete(budget: Budget): Promise<void> {
    const confirmed = await openConfirm(this.dialog, {
      title: `Delete ${budget.name}?`,
      message: 'Its spending and history will be removed. Transactions are not affected.',
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (!confirmed) return;
    try {
      await this.budgetsService.delete(budget.id);
      this.toast.success('Budget deleted.');
    } catch (error: unknown) {
      this.toast.error(error, 'Couldn’t delete the budget.');
    }
  }

  private categoryFor(budget: Budget): Category | undefined {
    if (!budget.category_id) return undefined;
    return this.categoriesService.categories().find((c) => c.id === budget.category_id);
  }

  /** The budget that was rolled forward from `historical`, if any. */
  successorFor(historical: Budget): Budget | undefined {
    const dayAfterEnd = new Date(historical.end_date);
    dayAfterEnd.setDate(dayAfterEnd.getDate() + 1);
    const nextStart = dayAfterEnd.toISOString().slice(0, 10);

    return this.rows().find(
      (b) =>
        !b.budget.is_historical &&
        b.budget.name === historical.name &&
        b.budget.category_id === historical.category_id &&
        b.budget.start_date === nextStart,
    )?.budget;
  }
}
