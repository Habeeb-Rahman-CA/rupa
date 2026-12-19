import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { filter, map } from 'rxjs';

import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatListModule } from '@angular/material/list';
import { OverlayService } from '@core/ui/overlay.service';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LucideAngularModule } from 'lucide-angular';

import { AuthService } from '@core/platform/auth.service';
import { MpinService } from '@core/platform/mpin.service';
import { ApplicationFeaturesService } from '@core/platform/application-features.service';
import { PwaUpdateService } from '@core/platform/pwa-update.service';
import { ThemeService } from '@core/platform/theme.service';
import { TIMEOUTS } from '@core/config/timeouts';
import { TransactionsService } from '@core/data/transactions.service';
import { CategoriesService } from '@core/data/categories.service';
import { DebtsService } from '@core/data/debts.service';
import { PeopleService } from '@core/data/people.service';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { MoneyHeldService } from '@core/data/money-held.service';
import { TransfersService } from '@core/data/transfers.service';
import { WalletsService } from '@core/data/wallets.service';
import { SubscriptionsService } from '@core/data/subscriptions.service';
import { InterestService } from '@core/data/interest.service';
import { BudgetsService } from '@core/data/budgets.service';
import { PushService } from '@core/platform/push.service';
import { APP_VERSION, RELEASE_NOTES, ReleaseNote } from '@core/app-version';
import { QuickAddSheetComponent } from '../features/transactions/quick-add-sheet.component';
import { PullToRefreshDirective } from '@shared/directives/pull-to-refresh.directive';
import { AppAvatarComponent } from '@shared/ui/app-avatar.component';
import { getAvatarColor, getInitial } from '@shared/utils/avatar-utils';

interface NavItem {
  path: string;
  label: string;
  icon: string;
  /** When true, the themed AI logo is rendered instead of the lucide icon. */
  logo?: boolean;
  /** When set, the item is hidden unless this feature flag is enabled. */
  featureKey?: string;
}

@Component({
  selector: 'app-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatButtonModule,
    MatMenuModule,
    MatSidenavModule,
    MatListModule,
    MatProgressSpinnerModule,
    LucideAngularModule,
    PullToRefreshDirective,
    AppAvatarComponent,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent implements AfterViewInit {
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly overlays = inject(OverlayService);
  private readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);
  private readonly pwaUpdateService = inject(PwaUpdateService);
  private readonly transactionsService = inject(TransactionsService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly debtsService = inject(DebtsService);
  private readonly peopleService = inject(PeopleService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly moneyHeldService = inject(MoneyHeldService);
  private readonly transfersService = inject(TransfersService);
  private readonly walletsService = inject(WalletsService);
  private readonly subscriptionsService = inject(SubscriptionsService);
  private readonly interestService = inject(InterestService);
  private readonly budgetsService = inject(BudgetsService);
  private readonly pushService = inject(PushService);
  private readonly mpin = inject(MpinService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('bottomNav') bottomNavRef?: ElementRef<HTMLElement>;

  constructor() {
    // Clear sensitive in-memory data when MPIN locks; reload on unlock.
    // Runs in constructor (injection context) so effect() is valid.
    let wasLocked = this.mpin.isLocked();
    effect(() => {
      const isLocked = this.mpin.isLocked();
      if (isLocked && !wasLocked) {
        this.clearSensitiveData();
      } else if (!isLocked && wasLocked) {
        void this.refreshAll();
      }
      wasLocked = isLocked;
    });

    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.applicationFeatures.loadFeatures();
      } else {
        this.applicationFeatures.features.set([]);
        this.applicationFeatures.featuresLoaded.set(false);
      }
    });
  }

  readonly pillStyle = signal({ left: '0px', width: '0px', opacity: 0 });
  readonly pillAnimated = signal(false);
  readonly isSigningOut = signal(false);

  readonly aiAssistantEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('AI_ASSISTANT'),
  );
  readonly pushNotificationsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('PUSH_NOTIFICATIONS'),
  );
  readonly quickAddEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('QUICK_ADD'),
  );
  readonly appLockEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('APP_LOCK'),
  );
  readonly dataResetEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('DATA_RESET'),
  );
  readonly budgetsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('BUDGETS'),
  );
  readonly categoriesEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('CATEGORIES'),
  );

  readonly isHandset = toSignal(
    this.breakpoints.observe([Breakpoints.Handset, Breakpoints.Small]).pipe(map((r) => r.matches)),
    { initialValue: false },
  );

  private readonly rawNavLeft: NavItem[] = [
    { path: '/dashboard', label: 'Home', icon: 'home' },
    { path: '/transactions', label: 'Txns', icon: 'receipt', featureKey: 'TRANSACTIONS' },
  ];
  private readonly rawNavRight: NavItem[] = [
    { path: '/debts', label: 'Owed', icon: 'handshake', featureKey: 'DEBTS' },
    { path: '/bank-accounts', label: 'Cards', icon: 'credit-card', featureKey: 'BANK_ACCOUNTS' },
  ];

  private readonly rawMoreNav: NavItem[] = [
    { path: '/reports', label: 'Reports', icon: 'trending-up', featureKey: 'REPORTS' },
    {
      path: '/ai-assistant',
      label: 'AI Assistant',
      icon: 'bot',
      logo: true,
      featureKey: 'AI_ASSISTANT',
    },
    { path: '/subscriptions', label: 'Subscriptions', icon: 'repeat', featureKey: 'SUBSCRIPTIONS' },
    { path: '/budgets', label: 'Budgets', icon: 'gauge', featureKey: 'BUDGETS' },
    {
      path: '/interest',
      label: 'Interest (Riba)',
      icon: 'percent',
      featureKey: 'INTEREST_TRACKING',
    },
    { path: '/categories', label: 'Categories', icon: 'tags', featureKey: 'CATEGORIES' },
    { path: '/people', label: 'People', icon: 'users', featureKey: 'PEOPLE' },
    { path: '/settings', label: 'Settings', icon: 'settings' },
    { path: '/settings', label: 'App Lock', icon: 'lock', featureKey: 'APP_LOCK' },
  ];

  readonly navLeft = computed(() =>
    this.rawNavLeft.filter(
      (item) =>
        !item.featureKey ||
        (this.applicationFeatures.featuresLoaded() &&
          this.applicationFeatures.isEnabledCached(item.featureKey)),
    ),
  );
  readonly navRight = computed(() =>
    this.rawNavRight.filter(
      (item) =>
        !item.featureKey ||
        (this.applicationFeatures.featuresLoaded() &&
          this.applicationFeatures.isEnabledCached(item.featureKey)),
    ),
  );
  readonly moreNav = computed(() =>
    this.rawMoreNav.filter(
      (item) =>
        !item.featureKey ||
        (this.applicationFeatures.featuresLoaded() &&
          this.applicationFeatures.isEnabledCached(item.featureKey)),
    ),
  );

  readonly appVersion = APP_VERSION;
  /**
   * What the "Reload Now" banner advertises: the *incoming* build's version
   * and notes (fetched from /version.json by PwaUpdateService). The bundle's
   * own constants describe the build already running, i.e. the previous
   * release — they are only the offline fallback.
   */
  readonly incomingVersion = computed(() => this.pwaUpdateService.latestVersion() ?? APP_VERSION);
  readonly whatsNew = computed<ReleaseNote[]>(() => {
    const hosted = this.pwaUpdateService.latestNotes();
    return hosted && hosted.length > 0 ? hosted : RELEASE_NOTES;
  });
  readonly balance = this.transactionsService.balance;
  readonly userEmail = computed(() => this.auth.user()?.email ?? '');
  readonly pwaUpdateAvailable = this.pwaUpdateService.updateAvailable;
  readonly isCheckingPwa = this.pwaUpdateService.isChecking;

  readonly fullDisplayName = computed(() => {
    const u = this.auth.user();
    if (!u) return '';
    const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
    const fromMeta =
      (typeof meta['name'] === 'string' ? meta['name'] : '') ||
      (typeof meta['full_name'] === 'string' ? meta['full_name'] : '');
    if (fromMeta && fromMeta.trim()) return fromMeta.trim();
    const email = u.email ?? '';
    return email ? email.split('@')[0] : '';
  });

  readonly avatarColor = computed(() => {
    const meta = (this.auth.user()?.user_metadata ?? {}) as Record<string, unknown>;
    const saved = typeof meta['avatar_color'] === 'string' ? meta['avatar_color'].trim() : '';
    return saved || getAvatarColor(this.fullDisplayName());
  });

  readonly initials = computed(() => getInitial(this.fullDisplayName()));

  readonly displayName = computed(() => {
    const u = this.auth.user();
    if (!u) return '';
    const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
    const fromMeta =
      (typeof meta['name'] === 'string' ? meta['name'] : '') ||
      (typeof meta['full_name'] === 'string' ? meta['full_name'] : '');
    if (fromMeta && fromMeta.trim()) {
      const first = fromMeta.trim().split(/\s+/)[0];
      return first.charAt(0).toUpperCase() + first.slice(1);
    }
    const email = u.email ?? '';
    if (!email) return '';
    const local = email.split('@')[0];
    return local.charAt(0).toUpperCase() + local.slice(1);
  });

  ngAfterViewInit(): void {
    // Initial measurement
    setTimeout(() => {
      this.updatePillPosition();
      requestAnimationFrame(() => {
        this.pillAnimated.set(true);
      });
    }, 50);

    // Listen to route changes to update active pill position
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        setTimeout(() => this.updatePillPosition(), 0);
        void this.refreshAll();
      });
  }

  @HostListener('window:resize')
  onResize(): void {
    this.updatePillPosition();
  }

  updatePillPosition(): void {
    if (!this.bottomNavRef) return;
    const navEl = this.bottomNavRef.nativeElement;
    const activeTab = navEl.querySelector('.tab.active') as HTMLElement | null;
    if (activeTab) {
      this.pillStyle.set({
        left: `${activeTab.offsetLeft}px`,
        width: `${activeTab.offsetWidth}px`,
        opacity: 1,
      });
    } else {
      this.pillStyle.set({ left: '0px', width: '0px', opacity: 0 });
    }
  }

  openQuickAdd(): void {
    this.overlays.openSheet(QuickAddSheetComponent);
  }

  onTabClick(event: MouseEvent, path: string): void {
    if (this.router.url.split('?')[0] === path) {
      event.preventDefault();
      const mainEl =
        document.querySelector('.mobile-main') || document.querySelector('.desktop-content');
      if (mainEl) {
        mainEl.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else {
      // Instantly glide pill on click frame
      const target = event.currentTarget as HTMLElement | null;
      if (target && target.classList.contains('tab')) {
        this.pillStyle.set({
          left: `${target.offsetLeft}px`,
          width: `${target.offsetWidth}px`,
          opacity: 1,
        });
      }
    }
  }

  async checkPwaUpdate(): Promise<void> {
    await this.pwaUpdateService.checkForUpdate(true);
  }

  async reloadPwa(): Promise<void> {
    await this.pwaUpdateService.reloadToUpdate();
  }

  async signOut(): Promise<void> {
    if (this.isSigningOut()) return;
    this.isSigningOut.set(true);
    await new Promise((resolve) => setTimeout(resolve, TIMEOUTS.PILL_ANIMATION_MS));
    await this.auth.signOut();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
    this.isSigningOut.set(false);
  }

  readonly refreshAll = async (): Promise<void> => {
    await this.auth.refreshIfPossible();
    await Promise.all([
      this.categoriesService.load(),
      this.peopleService.load(),
      this.bankAccountsService.load(),
      this.transactionsService.refresh(),
      this.debtsService.load(),
      this.moneyHeldService.load(),
      this.transfersService.load(),
      this.walletsService.load(),
      this.subscriptionsService.load(),
      this.interestService.load(),
      this.budgetsService.load(),
      this.pushService.init(),
    ]);
  };

  /** Wipe all sensitive in-memory data when MPIN locks. */
  private clearSensitiveData(): void {
    this.transactionsService.clear();
    this.bankAccountsService.clear();
    this.debtsService.clear();
    this.moneyHeldService.clear();
    this.transfersService.clear();
    this.walletsService.clear();
    this.subscriptionsService.clear();
    this.interestService.clear();
    this.budgetsService.clear();
    this.categoriesService.clear();
    this.peopleService.clear();
  }
}
