import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';

import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { LucideAngularModule } from 'lucide-angular';

import { PageHeaderComponent } from '../../shared/components/page-header.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { LoadingStateComponent } from '../../shared/components/loading-state.component';
import { SwipeableRowComponent } from '../../shared/components/swipeable-row.component';
import { openConfirm } from '../../shared/components/confirm-dialog.component';
import { SignedMoneyPipe } from '../../shared/pipes/signed-money.pipe';
import { DateFieldComponent } from '../../shared/components/date-field.component';
import { SelectFieldComponent, SelectOption } from '../../shared/components/select-field.component';
import { TransactionsService } from '../../core/services/transactions.service';
import { CategoriesService } from '../../core/services/categories.service';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import {
  BankAccount,
  Category,
  Transaction,
  isSavingsCategory,
} from '../../core/models/domain.models';
import {
  getCategoryColor,
  getCategoryIcon,
  isWalletSpendingCategory,
} from '../../shared/utils/category-utils';
import { errText } from '../../shared/utils/error-utils';
import { txOriginBadge } from '../../shared/utils/transaction-utils';
import {
  filterTransactions,
  relativeDayLabel,
  WALLET_CATEGORY_ID,
  summarizeTransactions,
  toIsoDate,
} from './transaction-filters';
import { ApplicationFeaturesService } from '../../core/services/application-features.service';

export interface EnrichedTransaction extends Transaction {
  label: string;
  subText: string;
  icon: string;
  color: string;
  isSavings: boolean;
  /** Entry-type tag (TXN, DEBT, TRANSFER…) — what kind of row this is. */
  originBadge: string;
}

export interface DayGroup {
  date: string;
  items: EnrichedTransaction[];
  dayTotal: number;
}

@Component({
  selector: 'app-transactions-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButtonModule,
    LucideAngularModule,
    PageHeaderComponent,
    EmptyStateComponent,
    LoadingStateComponent,
    SwipeableRowComponent,
    SignedMoneyPipe,
    DateFieldComponent,
    SelectFieldComponent,
  ],
  template: `
    @if (transactionsEnabled()) {
      <app-page-header title="Transactions" subtitle="Every entry, newest first" />

      @if (transactions().length > 0) {
        <div class="filter-toolbar" [class.has-filters]="filtersActive()">
          <button
            type="button"
            class="filter-toggle"
            [attr.aria-expanded]="filtersOpen()"
            (click)="toggleFilters()"
          >
            <lucide-icon name="filter" />
            <span>Filters</span>
            @if (filtersActive()) {
              <span class="active-filter-badge">Active</span>
            }
            <lucide-icon class="filter-chevron" [class.open]="filtersOpen()" name="chevron-down" />
          </button>
          @if (filtersActive()) {
            <button type="button" class="clear-filter-btn" (click)="clearFilters()">Clear</button>
          }
        </div>

        @if (filtersOpen()) {
          <section class="filter-panel app-card">
            <div class="filter-grid">
              <app-select-field
                label="Category"
                placeholder="All categories"
                [options]="categoryOptions()"
                [value]="selectedCategoryId()"
                (valueChange)="selectedCategoryId.set($any($event))"
              />
              <app-date-field
                label="From date"
                placeholder="Any date"
                [value]="fromDate()"
                (valueChange)="fromDate.set($event)"
              />
              <app-date-field
                label="To date"
                placeholder="Any date"
                [value]="toDate()"
                (valueChange)="toDate.set($event)"
              />
            </div>

            @if (invalidDateRange()) {
              <div class="filter-error" role="alert">
                The from date must be on or before the to date.
              </div>
            }
          </section>
        }
      }

      @if (filtersActive()) {
        <section class="filter-summary app-card">
          <div class="summary-stats">
            <div class="summary-stat">
              <span class="summary-label">Spend</span>
              <span class="summary-value money-negative">
                {{ filteredSummary().spend | signedMoney: 'out' }}
              </span>
            </div>
            <div class="summary-stat">
              <span class="summary-label">Income</span>
              <span class="summary-value money-positive">
                {{ filteredSummary().income | signedMoney: 'in' }}
              </span>
            </div>
            <div class="summary-stat">
              <span class="summary-label">Savings</span>
              <span class="summary-value money-savings">
                {{ filteredSummary().savings | signedMoney }}
              </span>
            </div>
          </div>
          <div class="summary-detail">
            {{ filteredTransactions().length }} transaction{{
              filteredTransactions().length === 1 ? '' : 's'
            }}
            shown
          </div>
        </section>
      }

      @if (isLoading()) {
        <app-loading-state label="Loading transactions…" />
      } @else if (groups().length === 0) {
        <app-empty-state
          icon="receipt"
          [title]="filtersActive() ? 'No matching transactions' : 'No transactions yet'"
          [message]="
            filtersActive()
              ? 'Try changing or clearing your filters.'
              : 'Tap the + button to add your first one.'
          "
        />
      } @else {
        @for (g of groups(); track g.date) {
          <section class="day">
            <div class="day-head">
              @if (dayLabel(g.date); as label) {
                <span class="day-date relative">{{ label }}</span>
              } @else {
                <span class="day-date">{{ g.date | date: 'EEE, MMM d' }}</span>
              }
              <span
                class="day-total"
                [class.money-negative]="g.dayTotal < 0"
                [class.money-positive]="g.dayTotal > 0"
              >
                {{ g.dayTotal | signedMoney }}
              </span>
            </div>

            <ul class="tx-list">
              @for (t of g.items; track t.id) {
                <app-swipeable-row
                  (delete)="confirmRemove(t)"
                  (tap)="onTxTap(t)"
                  [disabled]="isLinked(t)"
                >
                  <div class="tx-row">
                    <div class="tx-icon" [style.background]="t.color" style="position: relative;">
                      <lucide-icon [name]="t.icon" />
                      @if (isLinked(t)) {
                        <lucide-icon name="lock" class="lock-icon" />
                      }
                    </div>
                    <div class="tx-mid">
                      <div class="tx-title-row">
                        <div class="tx-title">{{ t.label }}</div>
                        <span class="tx-badge">{{ t.originBadge }}</span>
                      </div>
                      @if (t.subText) {
                        <div class="tx-sub">{{ t.subText }}</div>
                      }
                    </div>
                    <div
                      class="tx-amount"
                      [class.money-negative]="t.direction === 'out' && !t.isSavings"
                      [class.money-savings]="t.isSavings"
                      [class.money-positive]="t.direction === 'in' && !t.isSavings"
                    >
                      {{ t.amount | signedMoney: (t.isSavings ? 'out' : t.direction) }}
                    </div>
                  </div>
                </app-swipeable-row>
              }
            </ul>
          </section>
        }

        @if (hasMore() && !isLoading()) {
          <div class="load-sentinel" #loadSentinel></div>
        }
      }
    } @else {
      <app-empty-state
        icon="receipt"
        title="Transactions disabled"
        message="Transactions have been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      .day {
        margin-bottom: 20px;
      }
      .filter-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-height: 42px;
        margin: 0 0 12px;
        padding: 0 4px;
        background: var(--app-surface);
        border-radius: var(--app-radius-md);
      }
      .filter-toggle {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        border: 0;
        padding: 7px 9px;
        border-radius: 10px;
        background: transparent;
        color: var(--app-ink-muted);
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .filter-toggle:hover,
      .filter-toolbar.has-filters .filter-toggle {
        color: var(--app-accent);
      }
      .filter-toggle > lucide-icon:first-child {
        width: 16px;
        height: 16px;
      }
      .filter-chevron {
        width: 15px;
        height: 15px;
        transition: transform 0.15s ease;
      }
      .filter-chevron.open {
        transform: rotate(180deg);
      }
      .active-filter-badge {
        padding: 2px 7px;
        border-radius: 999px;
        background: var(--app-accent);
        color: var(--mat-sys-on-primary);
        font-size: 10px;
        letter-spacing: 0.02em;
      }
      .clear-filter-btn {
        border: 0;
        padding: 5px 8px;
        border-radius: 8px;
        background: transparent;
        color: var(--app-accent);
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .clear-filter-btn:hover {
        background: var(--app-accent-soft);
      }
      .filter-panel {
        padding: 12px;
        margin-bottom: 14px;
      }
      .filter-grid {
        display: grid;
        grid-template-columns: minmax(180px, 1.25fr) repeat(2, minmax(150px, 1fr));
        gap: 10px;
      }
      .filter-error {
        margin-top: 10px;
        padding: 9px 12px;
        border-radius: 10px;
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font-size: 12px;
      }
      .filter-summary {
        padding: 12px 14px 10px;
        margin-bottom: 16px;
      }
      .summary-stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
      }
      .summary-stat {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }
      .summary-label {
        color: var(--app-ink-muted);
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .summary-value {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 15px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .summary-detail {
        margin-top: 9px;
        padding-top: 8px;
        border-top: 1px solid var(--app-hairline);
        font-size: 12px;
        color: var(--app-ink-muted);
      }
      .day-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        padding: 0 4px 8px;
      }
      .day-date {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--app-ink-muted);
      }
      .day-date.relative {
        color: var(--app-ink);
      }
      .day-total {
        font-size: 13px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .tx-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      @media (max-width: 720px) {
        .filter-grid {
          grid-template-columns: 1fr;
        }
      }
      @media (max-width: 360px) {
        .summary-stats {
          gap: 5px;
        }
        .summary-value {
          font-size: 13px;
        }
      }
      .load-sentinel {
        width: 100%;
        height: 40px;
        margin-bottom: 16px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .lock-icon {
        position: absolute;
        bottom: 4px;
        right: 4px;
        width: 14px;
        height: 14px;
        color: var(--app-ink-inverse);
        filter: drop-shadow(0 0 1px rgba(0, 0, 0, 0.5));
      }
    `,
  ],
})
export class TransactionsPage {
  private readonly service = inject(TransactionsService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly transactionsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('TRANSACTIONS'),
  );
  readonly quickAddEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('QUICK_ADD'),
  );

  @ViewChild('loadSentinel') set loadSentinel(el: ElementRef | undefined) {
    this.sentinelEl = el;
    if (el) {
      this.setupScrollObserver();
    } else {
      this.observer?.disconnect();
      this.observer = null;
    }
  }
  private sentinelEl?: ElementRef;
  private observer: IntersectionObserver | null = null;

  readonly selectedCategoryId = signal<string | null>(null);
  readonly fromDate = signal<Date | null>(null);
  readonly toDate = signal<Date | null>(null);
  readonly filtersOpen = signal(false);

  readonly categoryMap = computed(() => {
    const map = new Map<string, Category>();
    for (const c of this.categoriesService.categories()) {
      map.set(c.id, c);
    }
    return map;
  });

  readonly bankAccountMap = computed(() => {
    const map = new Map<string, BankAccount>();
    for (const b of this.bankAccountsService.bankAccounts()) {
      map.set(b.id, b);
    }
    return map;
  });

  readonly transactions = this.service.transactions;
  readonly isLoading = this.service.isLoading;
  readonly hasMore = this.service.hasMore;
  readonly loadingMore = this.service.loadingMore;

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  private setupScrollObserver(): void {
    if (typeof window === 'undefined' || !this.sentinelEl) return;
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && this.hasMore() && !this.isLoading() && !this.loadingMore()) {
            void this.loadMore();
          }
        }
      },
      { root: null, rootMargin: '100px', threshold: 0.1 },
    );
    this.observer.observe(this.sentinelEl.nativeElement);
  }

  async loadMore(): Promise<void> {
    await this.service.loadMoreTransactions();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  readonly categoryOptions = computed<SelectOption<string>[]>(() => [
    { value: '', label: 'All categories', icon: 'layers-3' },
    { value: WALLET_CATEGORY_ID, label: 'Wallet spending', icon: 'wallet' },
    // The system "Wallet spending" category is already listed above as the
    // built-in wallet entry — skip it so the option never appears twice.
    ...this.categoriesService
      .categories()
      .slice()
      .filter((category) => !isWalletSpendingCategory(category))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((category) => ({
        value: category.id,
        label: category.name,
        icon: isSavingsCategory(category) ? 'piggy-bank' : getCategoryIcon(category.name),
      })),
  ]);

  readonly filterState = computed(() => ({
    categoryId: this.selectedCategoryId() || null,
    fromDate: toIsoDate(this.fromDate()),
    toDate: toIsoDate(this.toDate()),
  }));

  readonly invalidDateRange = computed(() => {
    const { fromDate, toDate } = this.filterState();
    return !!fromDate && !!toDate && fromDate > toDate;
  });

  readonly filtersActive = computed(() => {
    const filter = this.filterState();
    return !!filter.categoryId || !!filter.fromDate || !!filter.toDate;
  });

  readonly filteredTransactions = computed(() =>
    filterTransactions(this.transactions(), this.filterState()),
  );

  readonly savingsCategoryIds = computed(
    () =>
      new Set(
        this.categoriesService
          .categories()
          .filter((c) => isSavingsCategory(c))
          .map((c) => c.id),
      ),
  );

  readonly filteredSummary = computed(() =>
    summarizeTransactions(this.filteredTransactions(), this.savingsCategoryIds()),
  );

  readonly groups = computed<DayGroup[]>(() => {
    const list = this.filteredTransactions();
    const catMap = this.categoryMap();
    const bankMap = this.bankAccountMap();

    const groupMap = new Map<string, DayGroup>();

    for (const t of list) {
      const cat = t.category_id ? catMap.get(t.category_id) : undefined;
      const isSavings = isSavingsCategory(cat);
      const label =
        t.source === 'transfer'
          ? t.direction === 'in'
            ? 'Transfer in'
            : 'Transfer out'
          : t.source === 'wallet_spend'
            ? 'Wallet spending'
            : (cat?.name ?? (t.direction === 'in' ? 'Income' : 'Expense'));

      let bankName = '';
      if (t.payment_mode === 'cash') bankName = 'Cash';
      else if (t.payment_mode === 'bank') {
        const acc = t.bank_account_id ? bankMap.get(t.bank_account_id) : undefined;
        bankName = acc?.bank_name ?? 'Bank';
      }

      const parts: string[] = [];
      if (t.notes) parts.push(t.notes);
      if (bankName) parts.push(bankName);
      const subText = parts.join(' • ');

      const icon =
        t.source === 'transfer'
          ? 'arrow-left-right'
          : t.source === 'wallet_spend'
            ? 'wallet'
            : isSavings
              ? 'piggy-bank'
              : getCategoryIcon(label);
      const color =
        t.source === 'transfer'
          ? 'var(--app-accent)'
          : t.source === 'wallet_spend'
            ? 'var(--app-ink-muted)'
            : isSavings
              ? 'var(--app-savings)'
              : getCategoryColor(label);

      const enriched: EnrichedTransaction = {
        ...t,
        label,
        subText,
        icon,
        color,
        isSavings,
        originBadge: txOriginBadge(t.source),
      };

      const key = t.occurred_on;
      let group = groupMap.get(key);
      if (!group) {
        group = { date: key, items: [], dayTotal: 0 };
        groupMap.set(key, group);
      }
      group.items.push(enriched);
      const amt = Number(t.amount);
      if (t.source !== 'transfer' && t.source !== 'wallet_recharge') {
        group.dayTotal += t.direction === 'in' ? amt : -amt;
      }
    }

    return Array.from(groupMap.values());
  });

  /**
   * Group-header label: "Today"/"Yesterday" when the day is recent, null for
   * older days (the template falls back to "EEE, MMM d"). Called from the
   * template rather than memoized so the label rolls over at local midnight.
   */
  dayLabel(isoDate: string): 'Today' | 'Yesterday' | null {
    return relativeDayLabel(isoDate);
  }

  clearFilters(): void {
    this.selectedCategoryId.set(null);
    this.fromDate.set(null);
    this.toDate.set(null);
  }

  toggleFilters(): void {
    this.filtersOpen.update((open) => !open);
  }

  /** Linked entries (transfer, wallet_recharge, wallet_spend) cannot be swiped to delete. */
  isLinked(t: EnrichedTransaction): boolean {
    return t.source === 'transfer' || t.source === 'wallet_recharge' || t.source === 'wallet_spend';
  }

  onTxTap(t: EnrichedTransaction): void {
    // Tap on row content navigates to transaction details.
    // Route target to be wired when a detail page exists.
  }

  async confirmRemove(t: EnrichedTransaction): Promise<void> {
    if (this.isLinked(t)) {
      this.snack.open('This linked entry must be managed from its dedicated screen.', undefined, {
        duration: 3000,
      });
      return;
    }
    const ok = await openConfirm(this.dialog, {
      title: 'Delete transaction?',
      message: `Are you sure you want to delete ${t.label} entry of ₹${Number(t.amount).toFixed(2)}?`,
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (ok) {
      await this.remove(t);
    }
  }

  async remove(t: Transaction): Promise<void> {
    try {
      await this.service.delete(t.id);
      await this.service.refresh();
      this.snack.open('Deleted.', undefined, { duration: 2000 });
    } catch (e: unknown) {
      this.snack.open(errText(e, 'Could not delete.'), 'Dismiss', { duration: 4000 });
    }
  }
}
