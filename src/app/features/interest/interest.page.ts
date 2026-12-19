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

import { InterestEntry } from '../../core/models/domain.models';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { InterestService } from '../../core/services/interest.service';
import { ApplicationFeaturesService } from '../../core/services/application-features.service';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { PageHeaderComponent } from '../../shared/components/page-header.component';
import { AppSectionTabsComponent } from '../../shared/components/app-section-tabs.component';
import { AppChipComponent } from '../../shared/components/app-chip.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { LoadingStateComponent } from '../../shared/components/loading-state.component';
import { SwipeableRowComponent } from '../../shared/components/swipeable-row.component';
import { SignedMoneyPipe } from '../../shared/pipes/signed-money.pipe';
import { formatMoney } from '../../shared/utils/currency-utils';
import { openConfirm } from '../../shared/components/confirm-dialog.component';
import { AppSheetsService } from '../../core/ui/app-sheets.service';
import { OverlayService } from '../../core/ui/overlay.service';
import { RibaGuideDialogComponent } from './riba-guide-dialog.component';
import { ToastService } from '../../core/ui/toast.service';

@Component({
  selector: 'app-interest-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButtonModule,
    LucideAngularModule,
    PageHeaderComponent,
    AppSectionTabsComponent,
    AppChipComponent,
    EmptyStateComponent,
    LoadingStateComponent,
    SwipeableRowComponent,
    SignedMoneyPipe,
  ],
  template: `
    @if (interestTrackingEnabled()) {
      <app-page-header title="Interest" subtitle="Bank interest kept separate from income">
        <button
          class="guide-btn"
          type="button"
          (click)="openGuide()"
          aria-label="Open Riba guide"
          title="Riba guide"
        >
          <lucide-icon name="book-open" />
        </button>
        <button class="add-btn" type="button" (click)="openAdd()" aria-label="Add interest">
          <lucide-icon name="plus" />
          <span>Add interest</span>
        </button>
      </app-page-header>

      <app-section-tabs
        [tabs]="[
          { icon: 'handshake', label: 'Owed', hint: 'Loans and IOUs', link: '/debts' },
          { icon: 'wallet', label: 'Held', hint: 'For other people', link: '/money-held' },
          { icon: 'percent', label: 'Interest', hint: 'Riba tracker', link: '/interest' },
        ]"
      />

      @if (!isAvailable()) {
        <app-empty-state
          icon="info"
          title="Interest tracker needs setup"
          message="Apply database migration 0015_interest_tracker.sql, then reload the app."
        />
      } @else if (isLoading() && entries().length === 0) {
        <app-loading-state label="Loading interest…" />
      } @else if (entries().length === 0) {
        <app-empty-state
          icon="percent"
          title="No interest recorded yet"
          message="Log interest your bank actually credits, then dispose of it whenever you give it away. Nothing here is ever counted as income."
        >
          <button actions mat-flat-button color="primary" (click)="openAdd()">
            <lucide-icon name="plus" /> Add interest
          </button>
        </app-empty-state>
      } @else {
        <!-- TOTAL INTEREST + REMAINING DISPOSAL BALANCE -->
        <section class="balance-card app-card" aria-label="Interest totals">
          <div class="balance-main">
            <div class="balance-icon"><lucide-icon name="percent" /></div>
            <div class="balance-copy">
              <span class="micro-label">Total interest</span>
              <strong class="balance-total">{{ totalReceived() | signedMoney }}</strong>
            </div>
          </div>
          <div class="balance-side">
            <span class="micro-label">To dispose</span>
            <strong class="balance-pending" [class.is-zero]="pendingBalance() <= 0">{{
              pendingBalance() | signedMoney
            }}</strong>
          </div>
        </section>

        <button
          class="dispose-btn"
          mat-flat-button
          color="primary"
          type="button"
          [disabled]="pendingBalance() <= 0"
          (click)="openDispose()"
        >
          <lucide-icon name="gift" />
          Dispose balance
        </button>

        <!-- INTEREST ENTRIES -->
        <section class="list-head" aria-label="Interest received">
          <h2>Interest received</h2>
          <span class="count"
            >{{ entries().length }} entr{{ entries().length === 1 ? 'y' : 'ies' }}</span
          >
        </section>

        <ul class="entry-list">
          @for (entry of entries(); track entry.id) {
            <app-swipeable-row (delete)="confirmDeleteEntry(entry)">
              <div class="entry-row">
                <div class="entry-icon"><lucide-icon name="percent" /></div>
                <div class="entry-main">
                  <h3>{{ bankLabel(entry.bank_account_id) }}</h3>
                  <span class="entry-meta">
                    {{ entry.occurred_on | date: 'MMM d, y' }}
                    @if (entry.notes) {
                      · {{ entry.notes }}
                    }
                  </span>
                  @if (disposedFor(entry) > 0) {
                    <app-chip
                      [status]="remainingFor(entry) <= 0 ? 'active' : null"
                      [icon]="remainingFor(entry) <= 0 ? 'check' : null"
                      [label]="remainingFor(entry) <= 0 ? 'Disposed' : disposeLabel(entry)"
                    />
                  }
                </div>
                <strong class="entry-amount">{{ entry.amount | signedMoney }}</strong>
              </div>
            </app-swipeable-row>
          }
        </ul>
      }
    } @else {
      <app-empty-state
        icon="percent"
        title="Interest tracking disabled"
        message="Interest tracking has been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      .add-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        /* The global .add-btn rule is an icon button (width: 40px); this
           page has a labelled pill, so opt out of that fixed width. */
        width: auto;
        height: 40px;
        padding: 0 14px;
        border: 0;
        border-radius: 999px;
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        cursor: pointer;
        font: inherit;
        font-size: 13px;
        font-weight: 600;
      }
      .add-btn lucide-icon {
        width: 17px;
        height: 17px;
      }
      .guide-btn {
        display: inline-grid;
        place-items: center;
        width: 40px;
        height: 40px;
        padding: 0;
        border: 1px solid var(--app-hairline);
        border-radius: 999px;
        background: var(--app-surface);
        color: var(--app-ink-muted);
        cursor: pointer;
      }
      .guide-btn:hover {
        color: var(--app-accent);
        border-color: var(--app-accent);
      }
      .guide-btn lucide-icon {
        width: 17px;
        height: 17px;
      }

      /* Totals */
      .balance-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        margin-bottom: 12px;
        padding: 16px;
      }
      .balance-main {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .balance-icon {
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        border-radius: 13px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .balance-icon lucide-icon {
        width: 19px;
        height: 19px;
      }
      .balance-copy {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }
      .balance-total {
        color: var(--app-ink);
        font-size: 24px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        line-height: 1.1;
      }
      .balance-side {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 3px;
        flex: 0 0 auto;
      }
      .balance-pending {
        color: var(--app-ink);
        font-size: 17px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        line-height: 1.1;
      }
      .balance-pending.is-zero {
        color: var(--app-ink-muted);
        font-weight: 600;
      }

      .dispose-btn {
        width: 100%;
        height: 44px;
        margin: 0 0 16px;
        border-radius: 999px;
        font-size: 14px;
        font-weight: 600;
      }
      .dispose-btn lucide-icon {
        width: 17px;
        height: 17px;
        margin-right: 7px;
      }
      .dispose-btn:disabled {
        opacity: 0.5;
      }

      /* Entries */
      .list-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
        margin: 4px 4px 10px;
      }
      .list-head h2 {
        margin: 0;
        color: var(--app-ink);
        font-size: 15px;
        font-weight: 700;
      }
      .list-head .count {
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .entry-list {
        list-style: none;
        margin: 0 0 16px 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      .entry-row {
        display: grid;
        grid-template-columns: 40px minmax(0, 1fr) auto;
        gap: 12px;
        align-items: center;
        padding: 12px 16px;
        background: var(--app-surface);
        border-radius: var(--app-radius-md);
        border: 1px solid var(--app-hairline);
        box-shadow: var(--app-shadow-sm);
      }
      .entry-icon {
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        border-radius: 13px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .entry-icon lucide-icon {
        width: 19px;
        height: 19px;
      }
      .entry-main {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .entry-main h3 {
        margin: 0;
        overflow: hidden;
        color: var(--app-ink);
        font-size: 15px;
        font-weight: 700;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .entry-meta {
        display: block;
        overflow: hidden;
        color: var(--app-ink-muted);
        font-size: 12px;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .entry-amount {
        color: var(--app-positive);
        font-size: 17px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      @media (max-width: 640px) {
        .add-btn span {
          display: none;
        }
        .add-btn {
          width: 40px;
          justify-content: center;
          padding: 0;
        }
      }
      @media (max-width: 480px) {
        .balance-card {
          padding: 14px;
        }
        .balance-total {
          font-size: 21px;
        }
        .balance-pending {
          font-size: 15px;
        }
        .entry-amount {
          font-size: 16px;
        }
      }
    `,
  ],
})
export class InterestPage {
  private readonly toast = inject(ToastService);
  private readonly interestService = inject(InterestService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly dialog = inject(MatDialog);
  private readonly overlays = inject(OverlayService);
  private readonly sheets = inject(AppSheetsService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly interestTrackingEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('INTEREST_TRACKING'),
  );

  readonly entries = this.interestService.entries;
  readonly isLoading = this.interestService.isLoading;
  readonly isAvailable = this.interestService.isAvailable;
  readonly totalReceived = this.interestService.totalReceived;
  readonly pendingBalance = this.interestService.pendingBalance;

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  private readonly settings = inject(AppSettingsService);

  disposeLabel(entry: InterestEntry): string {
    return `${formatMoney(this.remainingFor(entry), this.settings.currency() ?? 'INR')} to dispose`;
  }

  bankLabel(bankAccountId: string): string {
    const account = this.bankAccountsService
      .bankAccounts()
      .find((item) => item.id === bankAccountId);
    return account?.bank_name || 'Bank account';
  }

  disposedFor(entry: InterestEntry): number {
    return this.interestService.disposedForEntry(entry.id);
  }

  remainingFor(entry: InterestEntry): number {
    return this.interestService.remainingForEntry(entry);
  }

  openAdd(): void {
    this.sheets.openAddInterest();
  }

  openGuide(): void {
    this.overlays.openSheet(RibaGuideDialogComponent);
  }

  openDispose(): void {
    this.sheets.openRecordDisposal();
  }

  async confirmDeleteEntry(entry: InterestEntry): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Delete this interest entry?',
      message:
        'Only this tracker record is removed — no personal transactions or balances are affected. Its disposal records are deleted with it.',
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (!ok) return;
    try {
      await this.interestService.deleteEntry(entry.id);
      this.toast.success('Interest entry deleted.');
    } catch (error: unknown) {
      this.toast.error(error, 'Couldn’t delete the entry.');
    }
  }
}
