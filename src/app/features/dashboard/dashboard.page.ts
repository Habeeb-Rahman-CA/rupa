import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  afterNextRender,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatBottomSheet, MatBottomSheetModule } from '@angular/material/bottom-sheet';
import { LucideAngularModule } from 'lucide-angular';

import { SignedMoneyPipe } from '../../shared/pipes/signed-money.pipe';
import { LineChartComponent, ChartPoint } from '../../shared/components/line-chart.component';
import { AuthService } from '../../core/services/auth.service';
import { TransactionsService } from '../../core/services/transactions.service';
import { CategoriesService } from '../../core/services/categories.service';
import { DebtsService } from '../../core/services/debts.service';
import {
  Category,
  CategoryKind,
  Transaction,
  StatsTransaction,
  isSavingsCategory,
} from '../../core/models/domain.models';
import { SetOpeningBalanceSheetComponent } from './set-opening-balance-sheet.component';
import { getCategoryColor, getCategoryIcon } from '../../shared/utils/category-utils';
import { txOriginBadge } from '../../shared/utils/transaction-utils';
import { QuickAddSheetComponent } from '../transactions/quick-add-sheet.component';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { ApplicationFeaturesService } from '../../core/services/application-features.service';

interface CategorySpend {
  id: string;
  name: string;
  amount: number;
}

type Range = 'week' | 'month' | 'year';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatBottomSheetModule,
    LucideAngularModule,
    SignedMoneyPipe,
    LineChartComponent,
  ],
  template: `
    @if (showBalanceBanner()) {
      <section class="starting-balance-banner app-card">
        <div class="banner-top">
          <div class="banner-badge">
            <lucide-icon name="wallet" />
          </div>
          <div class="banner-info">
            <h3>Set your starting balance</h3>
            <p>
              Add your current cash or bank balance so your monthly income and expense metrics
              remain 100% accurate.
            </p>
          </div>
        </div>
        <div class="banner-actions">
          @if (openingBalanceEnabled()) {
            <button
              mat-flat-button
              color="primary"
              data-testid="dashboard-balance-set"
              (click)="openSetBalance()"
            >
              Set Balance
            </button>
          }
          <button
            mat-button
            data-testid="dashboard-balance-dismiss"
            (click)="dismissBalanceBanner()"
          >
            Maybe later
          </button>
        </div>
      </section>
    }

    <!-- HERO -->
    <section class="hero app-card">
      <div class="hero-top">
        <div class="hero-balance-wrap">
          <div class="balance-label-row">
            <span class="micro-label">Balance</span>
            @if (openingBalanceEnabled()) {
              <button
                type="button"
                class="edit-balance-btn"
                data-testid="dashboard-balance-edit"
                (click)="openSetBalance()"
                title="Set starting balance"
              >
                <lucide-icon name="pencil" />
                <span>{{ openingBalance() === null ? 'Set starting balance' : 'Edit' }}</span>
              </button>
            }
          </div>
          <div
            class="hero-amount"
            data-testid="dashboard-balance"
            [class.money-negative]="balance() < 0"
            [style.font-size]="balanceFontSize()"
            [title]="balanceText()"
          >
            {{ balanceText() }}
          </div>
        </div>
        <mat-button-toggle-group
          [value]="range()"
          (change)="range.set($event.value)"
          hideSingleSelectionIndicator
          class="range-toggle"
          data-testid="dashboard-range-toggle"
        >
          <mat-button-toggle value="week" data-testid="dashboard-range-last7days"
            >Week</mat-button-toggle
          >
          <mat-button-toggle value="month" data-testid="dashboard-range-month"
            >Month</mat-button-toggle
          >
        </mat-button-toggle-group>
        @if (lastSynced()) {
          <p class="last-synced">
            <lucide-icon name="clock" /> Last synced {{ lastSynced() | date: 'short' }}
          </p>
        }
        @if (isOffline()) {
          <p class="offline-badge"><lucide-icon name="wifi-off" /> Offline</p>
        }
      </div>

      @if (chart().length >= 1) {
        <div class="chart-wrap">
          <app-line-chart
            [points]="chart()"
            [highlight]="chartHighlight()"
            color="var(--app-ink-dark)"
            [formatter]="chartFormatter"
          />
        </div>
      } @else {
        <div class="chart-empty">Add a few expenses to see your trend.</div>
      }

      <div class="chip-row">
        <div class="stat-chip">
          <div class="chip-icon">
            <lucide-icon name="arrow-up" />
          </div>
          <div class="chip-content">
            <div class="chip-label">Income</div>
            <div class="chip-value money-positive">
              {{ periodStats().received | signedMoney: 'in' }}
            </div>
          </div>
        </div>
        <div class="stat-chip negative">
          <div class="chip-icon">
            <lucide-icon name="arrow-down" />
          </div>
          <div class="chip-content">
            <div class="chip-label">Expense</div>
            <div class="chip-value money-negative">
              {{ periodStats().spent | signedMoney: 'out' }}
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- UNIFIED SAVINGS CARD -->
    <section class="savings-card app-card">
      <div class="savings-card-left">
        <div class="savings-badge">
          <lucide-icon name="piggy-bank" />
        </div>
        <div class="savings-info">
          <div class="micro-label">Total Savings</div>
          <div class="savings-amount money-savings">
            {{ totalSavings() | signedMoney }}
          </div>
          <div class="savings-sub font-medium">
            @if (periodStats().saved > 0) {
              <span class="money-savings">+{{ periodStats().saved | signedMoney }}</span> saved this
              period
            } @else if (totalSavings() > 0) {
              <span
                >No savings added this period · Total saved {{ totalSavings() | signedMoney }}</span
              >
            } @else {
              <span>No savings added this period</span>
            }
          </div>
        </div>
      </div>
    </section>

    <!-- REPORTS CTA -->
    <a routerLink="/reports" class="reports-cta" data-testid="dashboard-nav-reports">
      <span class="reports-cta-icon" aria-hidden="true">
        <lucide-icon name="trending-up" />
      </span>
      <span class="reports-cta-text">
        <strong>Reports</strong>
        <small>Trends, budgets and savings insights</small>
      </span>
      <lucide-icon name="chevron-right" class="reports-cta-arrow" aria-hidden="true" />
    </a>

    <!-- OWED STRIPE -->
    @if (theyOweTotal() > 0 || youOweTotal() > 0) {
      <section class="owed-row">
        <a routerLink="/debts" class="owed-card" data-testid="dashboard-nav-debts-they-owe">
          <div class="micro-label">They owe you</div>
          <div class="owed-value money-positive">{{ theyOweTotal() | signedMoney: 'in' }}</div>
        </a>
        <a routerLink="/debts" class="owed-card" data-testid="dashboard-nav-debts-you-owe">
          <div class="micro-label">You owe</div>
          <div class="owed-value money-negative">{{ youOweTotal() | signedMoney: 'out' }}</div>
        </a>
      </section>
    }

    <!-- SPENDING BY CATEGORY -->
    @if (topCategories().length > 0) {
      <div class="section-head">
        <h2>Spending by category</h2>
        <a routerLink="/reports" class="see-all" data-testid="dashboard-nav-categories-see-all"
          >See all</a
        >
      </div>
      <div class="tiles">
        @for (c of topCategories(); track c.id) {
          <div class="tile">
            <div class="tile-icon" [style.background]="tileColor(c.name)">
              <lucide-icon [name]="iconFor(c.name)" />
            </div>
            <div class="tile-name">{{ c.name }}</div>
            <div class="tile-amount money-negative">
              {{ c.amount | signedMoney: 'out' }}
            </div>
          </div>
        }
      </div>
    }

    <!-- RECENT TRANSACTIONS -->
    @if (recentEnriched().length > 0) {
      <div class="section-head">
        <h2>Recent transactions</h2>
        <a
          routerLink="/transactions"
          class="see-all"
          data-testid="dashboard-nav-transactions-see-all"
          >See all</a
        >
      </div>

      <ul class="tx-list">
        @for (t of recentEnriched(); track t.id; let last = $last) {
          <li class="tx-row" [class.last]="last">
            <div class="tx-icon" [style.background]="t.color">
              <lucide-icon [name]="t.icon" />
            </div>
            <div class="tx-mid">
              <div class="tx-title-row">
                <div class="tx-title">{{ t.label }}</div>
                <span class="tx-badge">{{ t.originBadge }}</span>
              </div>
              <div class="tx-sub">
                {{ t.occurred_on | date: 'MMM d' }}
                @if (t.notes) {
                  · {{ t.notes }}
                }
              </div>
            </div>
            <div
              class="tx-amount"
              [class.money-negative]="t.direction === 'out' && !t.isSavings"
              [class.money-savings]="t.isSavings"
              [class.money-positive]="t.direction === 'in' && !t.isSavings"
            >
              {{ t.amount | signedMoney: (t.isSavings ? 'out' : t.direction) }}
            </div>
          </li>
        }
      </ul>
    } @else {
      <button
        class="dashed-tile w-full"
        data-testid="dashboard-add-transaction"
        (click)="openQuickAdd()"
      >
        <lucide-icon name="plus" />
        Add your first transaction
      </button>
    }
  `,
  styles: [
    `
      /* ---------- Hero ------------------------------------------------- */
      .hero {
        padding: 20px;
        border-radius: var(--app-radius-xl);
      }
      .hero-top {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
      }
      .hero-balance-wrap {
        min-width: 0;
        flex: 1;
      }
      .hero-amount {
        margin-top: 4px;
        /* font-size is bound inline (balanceFontSize) so long values shrink
           instead of hitting the ellipsis. overflow-wrap is a safety net for
           extremely long values (e.g. 20+ digits) so they break instead of
           overflowing the card or becoming unreadable. The title tooltip still
           exposes the exact value on hover. */
        font-weight: 700;
        letter-spacing: -0.02em;
        color: var(--app-ink);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        overflow-wrap: break-word;
      }
      .hero-amount.money-negative {
        color: var(--app-negative);
      }

      .range-toggle {
        flex: 0 0 auto;
      }
      .range-toggle ::ng-deep .mat-button-toggle-label-content {
        padding: 0 10px !important;
        line-height: 28px !important;
        font-size: 12px !important;
      }
      .range-fallback {
        margin-top: 6px;
        font-size: 11px;
        color: var(--app-ink-muted);
        font-weight: 500;
      }
      .last-synced {
        margin-top: 6px;
        font-size: 11px;
        color: var(--app-ink-muted);
        font-weight: 500;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .last-synced lucide-icon {
        width: 11px;
        height: 11px;
        flex: 0 0 auto;
      }
      .offline-badge {
        margin-top: 6px;
        font-size: 11px;
        color: var(--app-negative);
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .offline-badge lucide-icon {
        width: 11px;
        height: 11px;
        flex: 0 0 auto;
      }
      .refresh-btn {
        display: grid;
        place-items: center;
        width: 34px;
        height: 34px;
        border-radius: 10px;
        border: 1px solid var(--app-hairline);
        background: var(--app-surface);
        color: var(--app-ink-muted);
        cursor: pointer;
        margin-left: 10px;
        transition:
          background 0.15s ease,
          color 0.15s ease;
      }
      .refresh-btn:hover {
        background: var(--app-bg-hover);
        color: var(--app-ink);
      }
      .refresh-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .refresh-icon {
        width: 16px;
        height: 16px;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      .refresh-icon.spin {
        animation: spin 1s linear infinite;
      }

      .chart-wrap {
        margin-top: 16px;
        position: relative;
      }
      .chart-empty {
        margin-top: 16px;
        padding: 24px 0;
        text-align: center;
        color: var(--app-ink-muted);
        font-size: 13px;
      }

      .chip-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 16px;
      }

      /* ---------- Savings card ----------------------------------------- */
      .savings-card {
        margin-top: 16px;
        padding: 16px 20px;
      }
      .savings-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
      }
      .savings-card-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        flex: 1;
      }
      .savings-badge {
        width: 44px;
        height: 44px;
        border-radius: 14px;
        background: var(--app-savings-soft);
        color: var(--app-savings);
        display: grid;
        place-items: center;
        flex: 0 0 auto;
      }
      .savings-badge lucide-icon {
        width: 22px;
        height: 22px;
      }
      .savings-info {
        min-width: 0;
      }
      .savings-amount {
        font-size: clamp(20px, 5.5vw, 24px);
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        line-height: 1.25;
        margin-top: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .savings-sub {
        font-size: 12px;
        color: var(--app-ink-muted);
        margin-top: 3px;
      }
      .move-savings-btn {
        background: var(--app-ink-dark) !important;
        color: var(--mat-sys-on-primary) !important;
        border-radius: var(--app-radius-md) !important;
        font-weight: 600 !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        padding: 0 16px !important;
        height: 40px !important;
      }
      .move-savings-btn lucide-icon {
        width: 16px;
        height: 16px;
      }

      /* ---------- Reports CTA ------------------------------------------- */
      .reports-cta {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 16px;
        padding: 12px 14px;
        border-radius: var(--app-radius-lg);
        background: var(--app-accent);
        color: var(--app-ink-inverse);
        text-decoration: none;
        box-shadow: var(--app-shadow-lg);
        transition:
          transform 0.15s ease,
          box-shadow 0.15s ease;
      }
      .reports-cta:hover {
        transform: translateY(-1px);
      }
      .reports-cta:active {
        transform: scale(0.985);
      }
      .reports-cta-icon {
        width: 42px;
        height: 42px;
        flex: 0 0 auto;
        border-radius: 13px;
        display: grid;
        place-items: center;
        background: var(--app-surface);
        color: var(--app-accent);
      }
      .reports-cta-icon lucide-icon {
        width: 20px;
        height: 20px;
      }
      .reports-cta-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1;
      }
      .reports-cta-text strong {
        font-size: 15px;
        font-weight: 700;
      }
      .reports-cta-text small {
        font-size: 12px;
        opacity: 0.72;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .reports-cta-arrow {
        width: 18px;
        height: 18px;
        flex: 0 0 auto;
        opacity: 0.75;
      }

      /* ---------- Owed row --------------------------------------------- */
      .owed-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 16px;
      }
      .owed-card {
        background: var(--app-surface);
        border-radius: var(--app-radius-lg);
        box-shadow: var(--app-shadow-md);
        padding: 12px 14px;
        text-decoration: none;
        color: inherit;
        min-width: 0;
      }
      .owed-value {
        margin-top: 6px;
        font-size: clamp(15px, 4.2vw, 18px);
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .see-all {
        color: var(--app-accent);
        font-size: 13px;
        font-weight: 500;
        text-decoration: none;
      }

      /* ---------- Category tiles --------------------------------------- */
      .tiles {
        display: flex;
        gap: 10px;
        overflow-x: auto;
        padding-bottom: 4px;
        margin: 0;
        padding-left: 20px;
        scroll-snap-type: x mandatory;
        position: relative;
      }
      .tile {
        background: var(--app-surface);
        border-radius: var(--app-radius-lg);
        box-shadow: var(--app-shadow-md);
        padding: 14px;
        min-width: 130px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        scroll-snap-align: start;
      }
      .tile-icon {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        display: grid;
        place-items: center;
        color: var(--app-ink-inverse);
      }
      .tile-icon lucide-icon {
        width: 22px;
        height: 22px;
      }
      .tile-name {
        font-size: 13px;
        color: var(--app-ink-muted);
      }
      .tile-amount {
        font-size: 15px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }

      /* ---------- Recent transactions ---------------------------------- */
      .tx-list {
        list-style: none;
        margin: 0 0 18px 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .tx-row.last {
        border-bottom: 0;
      }

      .w-full {
        width: 100%;
      }

      .starting-balance-banner {
        margin-bottom: 16px;
        padding: 16px;
        background: var(--app-surface);
        border: 1px solid var(--app-hairline);
        border-radius: var(--app-radius-lg);
        box-shadow: var(--app-shadow-md);
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .banner-top {
        display: flex;
        gap: 12px;
        align-items: flex-start;
      }
      .banner-badge {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        display: grid;
        place-items: center;
        flex: 0 0 auto;
      }
      .banner-badge lucide-icon {
        width: 18px;
        height: 18px;
      }
      .banner-info h3 {
        margin: 0;
        font-size: 14px;
        font-weight: 600;
        color: var(--app-ink);
      }
      .banner-info p {
        margin: 4px 0 0;
        font-size: 12px;
        color: var(--app-ink-muted);
        line-height: 1.35;
      }
      .banner-actions {
        display: flex;
        gap: 8px;
        justify-content: flex-end;
      }
      .balance-label-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .edit-balance-btn {
        background: none;
        border: none;
        padding: 0;
        font-size: 11px;
        font-weight: 600;
        color: var(--app-accent);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .edit-balance-btn lucide-icon {
        width: 12px;
        height: 12px;
      }
      .edit-balance-btn:hover {
        text-decoration: underline;
      }
    `,
  ],
})
export class DashboardPage {
  private readonly txService = inject(TransactionsService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly debtsService = inject(DebtsService);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly auth = inject(AuthService);
  private readonly appSettings = inject(AppSettingsService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly refreshing = signal(false);
  private readonly _lastSynced = signal<Date | null>(null);
  readonly lastSynced = this._lastSynced.asReadonly();
  readonly isOffline = signal(typeof navigator !== 'undefined' && !navigator.onLine);

  readonly openingBalanceEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('OPENING_BALANCE'),
  );

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.isOffline.set(false));
      window.addEventListener('offline', () => this.isOffline.set(true));
    }

    afterNextRender(() => {
      const tiles = document.querySelector('.tiles');
      if (!tiles) return;
      const updateHint = () => {
        this.showScrollHint.set(
          tiles.scrollWidth > tiles.clientWidth + 1 &&
            tiles.scrollLeft < tiles.scrollWidth - tiles.clientWidth - 1,
        );
      };
      tiles.addEventListener('scroll', updateHint, { passive: true });
      updateHint();
    });

    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  async refresh(): Promise<void> {
    if (this.refreshing() || this.isOffline()) return;
    this.refreshing.set(true);
    try {
      await this.txService.refresh();
      this._lastSynced.set(new Date());
    } finally {
      this.refreshing.set(false);
    }
  }

  readonly balance = this.txService.balance;
  readonly monthly = this.txService.monthly;
  readonly openingBalance = this.txService.openingBalance;
  readonly totalSavings = this.txService.totalSavings;

  private readonly moneyPipe = new SignedMoneyPipe();

  /** Full formatted balance — shown as the hover tooltip on the hero card. */
  readonly balanceText = computed(() => this.moneyPipe.transform(this.balance()));

  /**
   * Font size for the hero balance: longer values shrink the type instead of
   * being ellipsed, so the whole amount stays readable. A fixed 16px floor
   * keeps it legible; the `title` tooltip exposes the exact value regardless.
   */
  readonly balanceFontSize = computed(() => {
    const len = this.balanceText().length;
    const scale = len <= 14 ? 1 : len <= 18 ? 0.85 : len <= 22 ? 0.72 : 0.6;
    return `clamp(16px, calc(6.5vw * ${scale}), calc(32px * ${scale}))`;
  });
  readonly categoryMap = computed(() => {
    const map = new Map<string, Category>();
    for (const c of this.categoriesService.categories()) {
      map.set(c.id, c);
    }
    return map;
  });

  readonly recentEnriched = computed(() => {
    const catMap = this.categoryMap();
    return this.txService
      .transactions()
      .filter((t) => t.source !== 'wallet_recharge')
      .slice(0, 6)
      .map((t) => {
        const cat = t.category_id ? catMap.get(t.category_id) : undefined;
        const isSavings = isSavingsCategory(cat);
        const isTransfer = t.source === 'transfer';
        const categoryDeleted = t.category_id && !cat;
        const label = categoryDeleted
          ? 'Uncategorized'
          : isTransfer
            ? t.direction === 'in'
              ? 'Transfer in'
              : 'Transfer out'
            : t.source === 'wallet_spend'
              ? 'Wallet spending'
              : (cat?.name ?? (t.direction === 'in' ? 'Income' : 'Expense'));
        return {
          ...t,
          label,
          isSavings,
          originBadge: txOriginBadge(t.source),
          icon: categoryDeleted
            ? 'archive'
            : isTransfer
              ? 'arrow-left-right'
              : t.source === 'wallet_spend'
                ? 'wallet'
                : getCategoryIcon(label),
          color: categoryDeleted
            ? 'var(--app-ink-muted)'
            : isTransfer
              ? 'var(--app-accent)'
              : t.source === 'wallet_spend'
                ? 'var(--app-ink-muted)'
                : getCategoryColor(label),
        };
      });
  });

  readonly theyOweTotal = this.debtsService.theyOweYouTotal;
  readonly youOweTotal = this.debtsService.youOweTotal;

  private readonly _bannerDismissed = signal(false);
  readonly bannerDismissed = computed(() => {
    if (!this.auth.user()?.id) return this._bannerDismissed();
    return this._bannerDismissed() || this.appSettings.dismissBanner() === true;
  });

  readonly showBalanceBanner = computed(() => {
    return this.openingBalance() === null && !this.bannerDismissed();
  });

  readonly range = signal<Range>('month');

  /** Shows the right-edge scroll hint when category tiles overflow horizontally. */
  readonly showScrollHint = signal(false);

  /** Preferred display locale from app settings, falling back to browser locale. */
  readonly userLocale = computed(() => this.appSettings.locale() ?? navigator.language);

  readonly rangeUsed = computed<Range | 'last30'>(() => {
    const txs = this.txService.statsTransactions();
    const range = this.range();
    const now = new Date();

    let spent = 0;
    let received = 0;
    let saved = 0;

    for (const t of txs) {
      if (t.source === 'transfer' || t.source === 'wallet_recharge' || t.source === 'opening')
        continue;
      if (!t.occurred_on) continue;
      const [ty, tm, td] = t.occurred_on.split('-').map(Number);
      const txDate = new Date(ty, tm - 1, td);

      if (range === 'week') {
        if (txDate < new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7)) continue;
      } else if (range === 'month') {
        if (txDate < new Date(now.getFullYear(), now.getMonth(), 1)) continue;
      } else {
        if (txDate < new Date(now.getFullYear(), 0, 1)) continue;
      }

      const amt = Number(t.amount);
      if (t.direction === 'out') spent += amt;
      else if (t.direction === 'in') received += amt;
    }

    if (range === 'month' && spent === 0 && received === 0 && saved === 0 && txs.length > 0) {
      return 'last30';
    }
    return range;
  });

  readonly periodStats = computed(() => {
    const txs = this.txService.statsTransactions();
    const catMap = this.categoryMap();
    const range = this.rangeUsed();
    const now = new Date();

    let startDate: Date;
    if (range === 'week') {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    } else if (range === 'last30') {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    } else if (range === 'month') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else {
      startDate = new Date(now.getFullYear(), 0, 1);
    }

    let spent = 0;
    let received = 0;
    let saved = 0;

    for (const t of txs) {
      // Opening balance, transfers and wallet recharges are not period
      // income or expense — mirrors TransactionsService.monthly, which
      // excludes the same sources so the two figures can never diverge.
      if (t.source === 'transfer' || t.source === 'wallet_recharge' || t.source === 'opening')
        continue;
      if (!t.occurred_on) continue;
      const [ty, tm, td] = t.occurred_on.split('-').map(Number);
      const txDate = new Date(ty, tm - 1, td);

      if (txDate < startDate) continue;

      const amt = Number(t.amount);
      const cat = t.category_id ? catMap.get(t.category_id) : null;
      const isSavings = isSavingsCategory(cat);

      if (isSavings) {
        if (t.direction === 'out') saved += amt;
        else if (t.direction === 'in') saved -= amt;
      } else if (t.direction === 'out') {
        spent += amt;
      } else if (t.direction === 'in') {
        received += amt;
      }
    }

    return { spent, received, saved };
  });

  openSetBalance(): void {
    this.bottomSheet.open(SetOpeningBalanceSheetComponent);
  }

  openQuickAdd(): void {
    this.bottomSheet.open(QuickAddSheetComponent, { panelClass: 'quick-add-sheet' });
  }

  openMoveToSavings(): void {
    this.bottomSheet.open(QuickAddSheetComponent, {
      data: { defaultKind: 'savings' },
      panelClass: 'quick-add-sheet',
    });
  }

  async dismissBalanceBanner(): Promise<void> {
    await this.appSettings.upsertDismissBanner(true);
    this._bannerDismissed.set(true);
  }

  // Chart data based on range.
  readonly chart = computed<ChartPoint[]>(() => {
    const txs = this.txService.statsTransactions();
    switch (this.rangeUsed()) {
      case 'week':
        return this.bucketDaily(txs, 7);
      case 'last30':
        return this.bucketDaily(txs, 30);
      case 'month':
        return this.bucketDaily(txs, 30);
      case 'year':
        return this.bucketMonthly(txs, 12);
    }
  });

  // Highlight the peak spending day/month
  readonly chartHighlight = computed<number | null>(() => {
    const c = this.chart();
    if (c.length === 0) return null;
    let max = -Infinity;
    let idx = -1;
    for (let i = 0; i < c.length; i++) {
      if (c[i].value > max) {
        max = c[i].value;
        idx = i;
      }
    }
    return max > 0 ? idx : null;
  });

  readonly chartFormatter = (v: number): string =>
    new Intl.NumberFormat(this.userLocale(), {
      style: 'currency',
      currency: this.appSettings.currency() ?? 'INR',
      maximumFractionDigits: 0,
    }).format(v);

  readonly topCategories = computed<CategorySpend[]>(() => {
    const catMap = this.categoryMap();
    const txs = this.txService.statsTransactions();
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;

    const totals = new Map<string, number>();
    for (const t of txs) {
      if (t.source === 'transfer' || t.source === 'wallet_recharge') continue;
      if (t.direction !== 'out') continue;
      if (t.source === 'wallet_spend') {
        const walletId = '__wallet_spending__';
        totals.set(walletId, (totals.get(walletId) ?? 0) + Number(t.amount));
        continue;
      }
      if (!t.category_id) continue;
      const cat = catMap.get(t.category_id);
      if (cat?.kind === 'savings') continue; // Exclude savings from spending top tiles
      const [ty, tm] = t.occurred_on.split('-').map(Number);
      if (ty !== y || tm !== m) continue;
      totals.set(t.category_id, (totals.get(t.category_id) ?? 0) + Number(t.amount));
    }
    return [...totals.entries()]
      .map(([id, amount]) => ({
        id,
        name:
          id === '__wallet_spending__'
            ? 'Wallet spending'
            : (catMap.get(id)?.name ?? 'Uncategorized'),
        amount,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);
  });

  isSavingsTx(t: Transaction): boolean {
    const cat = this.categoriesService.categories().find((c) => c.id === t.category_id);
    return isSavingsCategory(cat);
  }

  txLabel(t: Transaction): string {
    const cat = this.categoriesService.categories().find((c) => c.id === t.category_id);
    if (cat) return cat.name;
    if (t.category_id) return 'Uncategorized';
    if (t.source === 'transfer') return t.direction === 'in' ? 'Transfer in' : 'Transfer out';
    if (t.source === 'wallet_spend') return 'Wallet spending';
    return t.direction === 'in' ? 'Income' : 'Expense';
  }

  readonly iconFor = getCategoryIcon;
  readonly tileColor = getCategoryColor;

  // -------- chart bucketing helpers ----------------------------------------

  private bucketDaily(txs: StatsTransaction[], days: number): ChartPoint[] {
    const buckets: ChartPoint[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const catsMap = new Map(this.categoriesService.categories().map((c) => [c.id, c.kind]));

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      buckets.push({
        label: this.dayLabel(d, days),
        value: 0,
      });
    }

    for (const t of txs) {
      if (t.source === 'transfer' || t.source === 'wallet_recharge') continue;
      if (t.direction !== 'out') continue;
      if (t.category_id && catsMap.get(t.category_id) === 'savings') continue;
      const [ty, tm, td] = t.occurred_on.split('-').map(Number);
      const d = new Date(ty, tm - 1, td);
      const diff = Math.round((today.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
      if (diff < 0 || diff >= days) continue;
      const idx = days - 1 - diff;
      buckets[idx].value += Number(t.amount);
    }
    return buckets;
  }

  private bucketMonthly(txs: StatsTransaction[], months: number): ChartPoint[] {
    const buckets: ChartPoint[] = [];
    const today = new Date();

    const catsMap = new Map(this.categoriesService.categories().map((c) => [c.id, c.kind]));

    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      buckets.push({
        label: d.toLocaleString(this.userLocale(), { month: 'short' }),
        value: 0,
      });
    }
    const startY = today.getFullYear();
    const startM = today.getMonth() - (months - 1);
    for (const t of txs) {
      if (t.source === 'transfer' || t.source === 'wallet_recharge') continue;
      if (t.direction !== 'out') continue;
      if (t.category_id && catsMap.get(t.category_id) === 'savings') continue;
      const [ty, tm] = t.occurred_on.split('-').map(Number);
      const idx = (ty - startY) * 12 + (tm - 1 - startM);
      if (idx < 0 || idx >= months) continue;
      buckets[idx].value += Number(t.amount);
    }
    return buckets;
  }

  private dayLabel(d: Date, span: number): string {
    if (span <= 7) return d.toLocaleString(this.userLocale(), { weekday: 'short' }).slice(0, 1);
    return d.getDate() % 5 === 0 || d.getDate() === 1 ? String(d.getDate()) : '';
  }
}
