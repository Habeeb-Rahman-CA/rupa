import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';

import { CategoriesService } from '@core/data/categories.service';
import { ApplicationFeaturesService } from '@core/platform/application-features.service';
import { EmptyStateComponent } from '@shared/ui/empty-state.component';
import { LoadingStateComponent } from '@shared/ui/loading-state.component';
import { AppSectionTabsComponent } from '@shared/ui/app-section-tabs.component';
import { PageHeaderComponent } from '@shared/ui/page-header.component';
import { TextFieldComponent } from '@shared/forms/text-field.component';
import { SwipeableRowComponent } from '@shared/lists/swipeable-row.component';
import { openConfirm } from '@shared/overlays/confirm-dialog.component';
import { Category, isSavingsCategory } from '@core/models/domain.models';
import { AppSheetsService } from '@core/ui/app-sheets.service';
import { getCategoryTileBackground, iconFor } from '@shared/utils/category-utils';
import { ToastService } from '@core/ui/toast.service';
import { withSubmit } from '@shared/utils/with-submit';

@Component({
  selector: 'app-categories-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatButtonToggleModule,
    LucideAngularModule,
    PageHeaderComponent,
    AppSectionTabsComponent,
    EmptyStateComponent,
    LoadingStateComponent,
    SwipeableRowComponent,
  ],
  template: `
    @if (categoriesEnabled()) {
      <app-page-header title="Categories" subtitle="Organize your expenses, income, and savings">
        <button class="add-btn" type="button" (click)="openAddDialog()" aria-label="Add category">
          <lucide-icon name="plus" />
        </button>
      </app-page-header>

      <app-section-tabs
        [tabs]="[
          {
            icon: 'tags',
            label: 'Categories',
            hint: 'Income & expense groups',
            link: '/categories',
          },
          { icon: 'users', label: 'People', hint: 'Friends & family', link: '/people' },
        ]"
      />

      @if (isLoading() && categories().length === 0) {
        <app-loading-state label="Loading categories…" />
      } @else if (categories().length === 0) {
        <app-empty-state
          icon="tags"
          title="Start with a few categories"
          message="Add your own above, or seed the essentials with one tap."
        />
        <div class="seed-wrap">
          <button mat-stroked-button (click)="seed()" [disabled]="submitting()">
            <lucide-icon name="sparkles" />
            Add the essentials
          </button>
        </div>
      } @else {
        <div class="filter-bar">
          <mat-button-toggle-group
            [value]="activeFilter()"
            (change)="activeFilter.set($event.value)"
            hideSingleSelectionIndicator
            class="app-toggle-group"
          >
            <mat-button-toggle value="all">All ({{ categories().length }})</mat-button-toggle>
            <mat-button-toggle value="savings">Savings ({{ savings().length }})</mat-button-toggle>
            <mat-button-toggle value="expense">Expense ({{ expenses().length }})</mat-button-toggle>
            <mat-button-toggle value="income">Income ({{ incomes().length }})</mat-button-toggle>
          </mat-button-toggle-group>
        </div>

        <!-- SAVINGS CATEGORIES -->
        @if (activeFilter() === 'all' || activeFilter() === 'savings') {
          <section class="group">
            <div class="group-head">
              <div class="kind-icon savings">
                <lucide-icon name="piggy-bank" />
              </div>
              <div class="group-title">
                <div class="group-label">Savings</div>
                <div class="group-count">
                  {{ savings().length }} {{ savings().length === 1 ? 'category' : 'categories' }}
                </div>
              </div>
            </div>
            @if (savings().length > 0) {
              <ul class="list">
                @for (c of savings(); track c.id) {
                  <app-swipeable-row (delete)="confirmRemove(c)">
                    <div class="row">
                      <button
                        type="button"
                        class="icon-tile icon-tile-btn"
                        [style.background]="colorFor(c.name)"
                        (click)="editIcon(c)"
                        [attr.aria-label]="'Change icon for ' + c.name"
                        title="Tap to change icon"
                      >
                        <lucide-icon [name]="iconFor(c.name, c.icon)" />
                      </button>
                      <div class="mid">
                        <div class="title">{{ c.name }}</div>
                        <div class="sub kind-tag savings">
                          <lucide-icon name="piggy-bank" /> Savings
                        </div>
                      </div>
                    </div>
                  </app-swipeable-row>
                }
              </ul>
            } @else {
              <div class="app-card placeholder">No savings categories yet.</div>
            }
          </section>
        }

        <!-- EXPENSE CATEGORIES -->
        @if (activeFilter() === 'all' || activeFilter() === 'expense') {
          <section class="group">
            <div class="group-head">
              <div class="kind-icon negative">
                <lucide-icon name="arrow-down" />
              </div>
              <div class="group-title">
                <div class="group-label">Expense</div>
                <div class="group-count">
                  {{ expenses().length }} {{ expenses().length === 1 ? 'category' : 'categories' }}
                </div>
              </div>
            </div>
            @if (expenses().length > 0) {
              <ul class="list">
                @for (c of expenses(); track c.id) {
                  <app-swipeable-row (delete)="confirmRemove(c)">
                    <div class="row">
                      <button
                        type="button"
                        class="icon-tile icon-tile-btn"
                        [style.background]="colorFor(c.name)"
                        (click)="editIcon(c)"
                        [attr.aria-label]="'Change icon for ' + c.name"
                        title="Tap to change icon"
                      >
                        <lucide-icon [name]="iconFor(c.name, c.icon)" />
                      </button>
                      <div class="mid">
                        <div class="title">{{ c.name }}</div>
                        <div class="sub kind-tag negative">
                          <lucide-icon name="arrow-down" /> Expense
                        </div>
                      </div>
                    </div>
                  </app-swipeable-row>
                }
              </ul>
            } @else {
              <div class="app-card placeholder">No expense categories yet.</div>
            }
          </section>
        }

        <!-- INCOME CATEGORIES -->
        @if (activeFilter() === 'all' || activeFilter() === 'income') {
          <section class="group">
            <div class="group-head">
              <div class="kind-icon positive">
                <lucide-icon name="arrow-up" />
              </div>
              <div class="group-title">
                <div class="group-label">Income</div>
                <div class="group-count">
                  {{ incomes().length }} {{ incomes().length === 1 ? 'category' : 'categories' }}
                </div>
              </div>
            </div>
            @if (incomes().length > 0) {
              <ul class="list">
                @for (c of incomes(); track c.id) {
                  <app-swipeable-row (delete)="confirmRemove(c)">
                    <div class="row">
                      <button
                        type="button"
                        class="icon-tile icon-tile-btn"
                        [style.background]="colorFor(c.name)"
                        (click)="editIcon(c)"
                        [attr.aria-label]="'Change icon for ' + c.name"
                        title="Tap to change icon"
                      >
                        <lucide-icon [name]="iconFor(c.name, c.icon)" />
                      </button>
                      <div class="mid">
                        <div class="title">{{ c.name }}</div>
                        <div class="sub kind-tag positive">
                          <lucide-icon name="arrow-up" /> Income
                        </div>
                      </div>
                    </div>
                  </app-swipeable-row>
                }
              </ul>
            } @else {
              <div class="app-card placeholder">No income categories yet.</div>
            }
          </section>
        }
      }
    } @else {
      <app-empty-state
        icon="tags"
        title="Categories disabled"
        message="Categories have been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      .filter-bar {
        margin-bottom: 20px;
        width: 100%;
        display: flex;
        justify-content: center;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
        padding: 2px 0 4px;
      }
      .filter-bar::-webkit-scrollbar {
        display: none;
      }
      .app-toggle-group {
        display: inline-flex;
        width: 100%;
        min-width: max-content;
        border-radius: 999px !important;
        background: var(--app-canvas) !important;
        border: 1px solid var(--app-hairline) !important;
        padding: 3px !important;
      }
      .app-toggle-group mat-button-toggle {
        flex: 1 0 auto;
        border-radius: 999px !important;
        border: 0 !important;
      }
      ::ng-deep .app-toggle-group .mat-button-toggle-label-content {
        white-space: nowrap !important;
        font-size: 13px !important;
        font-weight: 600 !important;
        padding: 0 16px !important;
        line-height: 36px !important;
      }
      @media (max-width: 600px) {
        .app-toggle-group {
          width: auto;
        }
        ::ng-deep .app-toggle-group .mat-button-toggle-label-content {
          font-size: 12px !important;
          padding: 0 12px !important;
          line-height: 34px !important;
        }
      }
      .add-form {
        display: flex;
        gap: 12px;
        align-items: flex-end;
        flex-wrap: wrap;
      }
      .name {
        flex: 1;
        min-width: 200px;
      }
      .right {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .group {
        margin-bottom: 24px;
      }
      .group-head {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 4px 4px 10px;
      }
      .kind-icon {
        width: 32px;
        height: 32px;
        border-radius: 999px;
        display: grid;
        place-items: center;
        flex: 0 0 auto;

        lucide-icon {
          width: 16px;
          height: 16px;
        }
      }
      .kind-icon.negative {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .kind-icon.positive {
        background: var(--app-positive-soft);
        color: var(--app-positive);
      }
      .kind-icon.savings {
        background: var(--app-savings-soft);
        color: var(--app-savings);
      }
      .group-title {
        display: flex;
        flex-direction: column;
      }
      .group-label {
        font-size: 15px;
        font-weight: 700;
        color: var(--app-ink);
        line-height: 1.1;
      }
      .group-count {
        font-size: 12px;
        color: var(--app-ink-muted);
        margin-top: 2px;
      }

      .sub {
        font-size: 11px;
        margin-top: 3px;
      }
      .kind-tag {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        font-weight: 600;

        lucide-icon {
          width: 12px;
          height: 12px;
        }
      }
      .kind-tag.negative {
        color: var(--app-negative);
      }
      .kind-tag.positive {
        color: var(--app-positive);
      }
      .kind-tag.savings {
        color: var(--app-savings);
      }
      .list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      .icon-tile-btn {
        border: 0;
        padding: 0;
        cursor: pointer;
        transition: transform 120ms ease;
      }
      .icon-tile-btn:active {
        transform: scale(0.92);
      }
      .icon-tile-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }

      .row {
        display: grid;
        grid-template-columns: 40px 1fr;
        gap: 12px;
        align-items: center;
        padding: 10px 16px;
        background: var(--app-surface);
        border-radius: var(--app-radius-md);
        border: 1px solid var(--app-hairline);
        box-shadow: var(--app-shadow-sm);
      }
      .icon-tile {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        display: grid;
        place-items: center;
        color: var(--app-ink-inverse);
      }
      .icon-tile lucide-icon {
        width: 22px;
        height: 22px;
      }
      .title {
        font-size: 14px;
        font-weight: 600;
        color: var(--app-ink);
      }
      .seed-wrap {
        display: flex;
        justify-content: center;
        margin-top: 12px;
      }
    `,
  ],
})
export class CategoriesPage {
  private readonly toast = inject(ToastService);
  private readonly service = inject(CategoriesService);
  private readonly dialog = inject(MatDialog);
  private readonly sheets = inject(AppSheetsService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly categoriesEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('CATEGORIES'),
  );

  readonly activeFilter = signal<'all' | 'savings' | 'expense' | 'income'>('all');

  readonly categories = this.service.categories;
  readonly isLoading = this.service.isLoading;
  readonly savings = computed(() => this.categories().filter((c) => isSavingsCategory(c)));
  readonly expenses = computed(() =>
    this.categories().filter((c) => c.kind === 'expense' && !isSavingsCategory(c)),
  );
  readonly incomes = computed(() =>
    this.categories().filter((c) => c.kind === 'income' && !isSavingsCategory(c)),
  );

  readonly submitting = signal(false);

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  openAddDialog(): void {
    this.sheets.openAddCategory();
  }

  editIcon(c: Category): void {
    this.sheets.openEditCategoryIcon(c);
  }

  async confirmRemove(c: Category): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: `Delete "${c.name}"?`,
      message: 'Are you sure you want to delete this category?',
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (ok) {
      await this.remove(c.id);
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await this.service.delete(id);
    } catch (e: unknown) {
      this.toast.error(e, 'Couldn’t delete — please try again.');
    }
  }

  async seed(): Promise<void> {
    await withSubmit(
      this.submitting,
      async () => {
        await this.service.seedDefaults();
        this.toast.success('Common categories added — you’re set.');
      },
      (e) => this.toast.error(e, 'Couldn’t seed — please try again.'),
    );
  }

  readonly iconFor = iconFor;
  readonly colorFor = getCategoryTileBackground;
}
