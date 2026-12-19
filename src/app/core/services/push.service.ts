import { Injectable, computed, effect, inject, signal, WritableSignal } from '@angular/core';
import { SwPush } from '@angular/service-worker';

import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';
import { getErrorMessage } from '../../shared/utils/error-utils';
import { TIMEOUTS } from '../time/timeouts';

export type PushCategory =
  | 'renewals'
  | 'low_balance'
  | 'budget'
  | 'daily_expense'
  | 'daily_confirm'
  | 'weekly_expense'
  | 'monthly_expense';

export type PushCategoryState = 'on' | 'off' | 'unknown';

/**
 * Web Push state for this device.
 *
 *  - `unsupported` — the browser has no Notification/Push/service-worker APIs
 *  - `dev`         — service worker disabled (dev build); push runs in prod
 *  - `denied`      — the user blocked notifications (site settings must be used)
 *  - `misconfigured` — the server has no VAPID keys configured; push cannot work
 *  - `off`         — no subscription yet (permission may or may not be granted)
 *  - `active`      — permission granted and this device is subscribed
 */
export type PushStatus = 'unsupported' | 'dev' | 'denied' | 'misconfigured' | 'off' | 'active';

/**
 * Owns everything push-related on the client:
 *  - permission is ONLY requested from `enable()` (an explicit user action),
 *  - one row in `push_subscriptions` per device, kept in sync (healed after
 *    browser-side rotation via `pushsubscriptionchange`, removed on disable),
 *  - per-category preferences (missing row = enabled).
 *
 * Sending, scheduling and de-duplication all happen on the backend — this
 * service never sends anything itself and there are no browser timers.
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly swPush = inject(SwPush);
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  readonly isSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'PushManager' in window &&
    'serviceWorker' in navigator;

  readonly permission = signal<NotificationPermission>(
    this.isSupported ? Notification.permission : 'denied',
  );
  readonly hasSubscription = signal(false);
  readonly busy = signal(false);
  /**
   * True while `init()` is re-checking this device's subscription (startup,
   * login). The settings card shows a spinner instead of "Turn notifications
   * on", so a reopened app doesn't look like push was never enabled.
   */
  readonly checking = signal(false);
  /** Feedback line for the settings card (success or error, transient). */
  readonly message = signal<string | null>(null);

  readonly renewalsEnabled = signal(true);
  readonly lowBalanceEnabled = signal(true);
  readonly budgetEnabled = signal(true);
  readonly dailyExpenseEnabled = signal(true);
  readonly dailyConfirmEnabled = signal(true);
  readonly weeklyExpenseEnabled = signal(true);
  readonly monthlyExpenseEnabled = signal(true);

  /** Per-category busy flags — prevents rapid concurrent toggles from
   *  desyncing the client signal with the server. */
  private readonly categoryBusy = signal<Record<PushCategory, boolean>>({
    renewals: false,
    low_balance: false,
    budget: false,
    daily_expense: false,
    daily_confirm: false,
    weekly_expense: false,
    monthly_expense: false,
  });

  readonly status = computed<PushStatus>(() => {
    if (!this.isSupported) return 'unsupported';
    if (!environment.vapidPublicKey) return 'misconfigured';
    if (!this.swPush.isEnabled) return 'dev';
    if (this.permission() === 'denied') return 'denied';
    if (this.permission() === 'granted' && this.hasSubscription()) return 'active';
    return 'off';
  });

  /** Returns true while a server upsert for `category` is in flight. */
  isCategoryBusy(category: PushCategory): boolean {
    return this.categoryBusy()[category] ?? false;
  }

  readonly renewalsState = computed<PushCategoryState>(() =>
    this.renewalsEnabled() ? 'on' : 'off',
  );
  readonly lowBalanceState = computed<PushCategoryState>(() =>
    this.lowBalanceEnabled() ? 'on' : 'off',
  );
  readonly budgetState = computed<PushCategoryState>(() => (this.budgetEnabled() ? 'on' : 'off'));
  readonly dailyExpenseState = computed<PushCategoryState>(() =>
    this.dailyExpenseEnabled() ? 'on' : 'off',
  );
  readonly dailyConfirmState = computed<PushCategoryState>(() =>
    this.dailyConfirmEnabled() ? 'on' : 'off',
  );
  readonly weeklyExpenseState = computed<PushCategoryState>(() =>
    this.weeklyExpenseEnabled() ? 'on' : 'off',
  );
  readonly monthlyExpenseState = computed<PushCategoryState>(() =>
    this.monthlyExpenseEnabled() ? 'on' : 'off',
  );

  private readonly categorySignals: Record<PushCategory, WritableSignal<boolean>> = {
    renewals: this.renewalsEnabled,
    low_balance: this.lowBalanceEnabled,
    budget: this.budgetEnabled,
    daily_expense: this.dailyExpenseEnabled,
    daily_confirm: this.dailyConfirmEnabled,
    weekly_expense: this.weeklyExpenseEnabled,
    monthly_expense: this.monthlyExpenseEnabled,
  };

  private initPromise: Promise<void> | null = null;
  private watchingRotation = false;

  constructor() {
    // Push state belongs to the signed-in user: re-establish this device's
    // subscription whenever the session appears (cold start with a restored
    // session, or login) and clear the per-user state on sign-out. Without
    // this, nothing ran init() on startup — the only other caller is the
    // pull-to-refresh — so a reopened app kept offering "Turn notifications
    // on" even though the device was already subscribed.
    effect(() => {
      if (this.auth.user()) void this.init();
      else void this.onSignOut();
    });
  }

  // --------------------------------------------------------------- lifecycle

  /**
   * Re-checks this device on startup / login: loads preferences, reconciles
   * the push subscription (heals lost rows, silently re-subscribes after
   * browser rotation when permission is already granted) and starts watching
   * for `pushsubscriptionchange`. Never requests permission here.
   *
   * Safe to call again at any time — concurrent callers share one run.
   */
  async init(): Promise<void> {
    if (!this.isSupported || !this.swPush.isEnabled) return;
    if (!this.auth.user()) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.runInit().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async runInit(): Promise<void> {
    this.checking.set(true);
    try {
      this.watchRotation();
      await this.loadPreferences();
      await this.reconcile();
    } finally {
      this.checking.set(false);
    }
  }

  /** Clear per-user state on sign-out (keeps the browser permission alone). */
  reset(): void {
    this.hasSubscription.set(false);
    this.checking.set(false);
    this.permission.set(this.isSupported ? Notification.permission : 'denied');
    this.renewalsEnabled.set(true);
    this.lowBalanceEnabled.set(true);
    this.budgetEnabled.set(true);
    this.dailyExpenseEnabled.set(true);
    this.dailyConfirmEnabled.set(true);
    this.weeklyExpenseEnabled.set(true);
    this.monthlyExpenseEnabled.set(true);
    this.message.set(null);
  }

  /**
   * Sign-out cleanup: delete this device's push_subscriptions row for the
   * current user and unsubscribe the browser, so the device stops receiving
   * the old user's notifications after sign-out.
   */
  private async onSignOut(): Promise<void> {
    this.reset();
    try {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
      const userId = this.auth.user()?.id;
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription?.endpoint && userId) {
        await this.supabase.client
          .from('push_subscriptions')
          .delete()
          .eq('owner_id', userId)
          .eq('endpoint', subscription.endpoint);
      }
      if (subscription) {
        await subscription.unsubscribe();
      }
      this.hasSubscription.set(false);
    } catch (error: unknown) {
      console.error('Failed to clean up push subscription on sign-out', error);
    }
  }

  /**
   * Browser rotates/invalidates the subscription (key rotation, expiry) and
   * the service worker broadcasts the change — follow it: persist the new
   * subscription, drop the old endpoint's row. If the browser could not
   * produce a replacement, `reconcile()` on the next load re-subscribes.
   */
  private watchRotation(): void {
    if (this.watchingRotation) return;
    this.watchingRotation = true;
    this.swPush.pushSubscriptionChanges.subscribe({
      next: ({ oldSubscription, newSubscription }) => {
        void this.handleRotation(oldSubscription, newSubscription);
      },
      error: () => {
        // SwPush observables error when the SW is unavailable — nothing to do.
        this.watchingRotation = false;
      },
    });
  }

  private async handleRotation(
    oldSubscription: PushSubscription | null,
    newSubscription: PushSubscription | null,
  ): Promise<void> {
    try {
      const userId = this.auth.user()?.id;
      if (!userId) return;
      if (oldSubscription?.endpoint) {
        await this.supabase.client
          .from('push_subscriptions')
          .delete()
          .eq('owner_id', userId)
          .eq('endpoint', oldSubscription.endpoint);
      }
      if (newSubscription) {
        await this.persist(userId, newSubscription);
      } else {
        this.hasSubscription.set(false);
      }
    } catch (error: unknown) {
      console.error('Failed to follow push subscription change', error);
    }
  }

  // ---------------------------------------------------------------- actions

  /**
   * Explicit user action: ask for permission, subscribe, persist the device.
   * This is the ONLY place `Notification.requestPermission()` is called.
   */
  async enable(): Promise<void> {
    if (this.busy()) return;
    if (!this.isSupported) {
      this.message.set('This browser does not support push notifications.');
      return;
    }
    if (!this.swPush.isEnabled) {
      this.message.set(
        'Push notifications run in the production build — not available while developing.',
      );
      return;
    }

    this.busy.set(true);
    this.message.set(null);
    try {
      const result = await Notification.requestPermission();
      this.permission.set(result);
      if (result !== 'granted') {
        this.message.set(
          result === 'denied'
            ? 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.'
            : 'Permission not granted — notifications stay off.',
        );
        return;
      }
      await this.reconcile();
      this.message.set(
        this.hasSubscription()
          ? 'Notifications enabled on this device.'
          : 'Could not register this device for notifications.',
      );
    } catch (error: unknown) {
      this.message.set(getErrorMessage(error, 'Couldn’t enable notifications.'));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Turn push off on THIS device only: drop its row (other devices keep
   * working) and unsubscribe the browser.
   */
  async disable(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      const userId = this.auth.user()?.id;
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription?.endpoint && userId) {
        await this.supabase.client
          .from('push_subscriptions')
          .delete()
          .eq('owner_id', userId)
          .eq('endpoint', subscription.endpoint);
      }
      if (subscription) {
        await subscription.unsubscribe();
      }
      this.hasSubscription.set(false);
      this.message.set('Notifications turned off on this device.');
    } catch (error: unknown) {
      this.message.set(getErrorMessage(error, 'Couldn’t turn off notifications.'));
    } finally {
      this.busy.set(false);
    }
  }

  // ------------------------------------------------------------ preferences

  async setCategory(category: PushCategory, enabled: boolean): Promise<void> {
    // Guard against rapid concurrent toggles for the same category.
    if (this.categoryBusy()[category]) return;

    const signal_ = this.categorySignals[category];
    const previous = signal_();
    signal_.set(enabled);
    const userId = this.auth.user()?.id;
    if (!userId) return;
    this.categoryBusy.update((busy) => ({ ...busy, [category]: true }));
    try {
      const { error } = await this.supabase.client.from('push_preferences').upsert(
        {
          owner_id: userId,
          category,
          enabled,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'owner_id,category' },
      );
      if (error) throw error;
    } catch (error: unknown) {
      signal_.set(previous);
      this.message.set(getErrorMessage(error, "Couldn't save the notification setting."));
    } finally {
      this.categoryBusy.update((busy) => ({ ...busy, [category]: false }));
    }
  }

  private async loadPreferences(): Promise<void> {
    const userId = this.auth.user()?.id;
    if (!userId) return;
    try {
      const { data, error } = await this.supabase.client
        .from('push_preferences')
        .select('category, enabled')
        .eq('owner_id', userId);
      if (error) throw error;
      const rows = (data ?? []) as { category: PushCategory; enabled: boolean }[];
      // No row = category enabled (opt-out model; matches the backend).
      this.renewalsEnabled.set(rows.find((r) => r.category === 'renewals')?.enabled ?? true);
      this.lowBalanceEnabled.set(rows.find((r) => r.category === 'low_balance')?.enabled ?? true);
      this.budgetEnabled.set(rows.find((r) => r.category === 'budget')?.enabled ?? true);
      this.dailyExpenseEnabled.set(
        rows.find((r) => r.category === 'daily_expense')?.enabled ?? true,
      );
      this.dailyConfirmEnabled.set(
        rows.find((r) => r.category === 'daily_confirm')?.enabled ?? true,
      );
      this.weeklyExpenseEnabled.set(
        rows.find((r) => r.category === 'weekly_expense')?.enabled ?? true,
      );
      this.monthlyExpenseEnabled.set(
        rows.find((r) => r.category === 'monthly_expense')?.enabled ?? true,
      );
    } catch (error: unknown) {
      console.error('Failed to load push preferences', error);
    }
  }

  // ------------------------------------------------- subscription management

  /**
   * Ensure this device has a live subscription and the DB knows about it.
   * Called from `enable()` (after permission was just granted) and from
   * `init()` when permission is already granted (renewal — no prompt shown).
   */
  private async reconcile(): Promise<void> {
    if (this.permission() !== 'granted') return;
    try {
      const registration = await this.waitForRegistration();
      if (!registration) return;

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(environment.vapidPublicKey),
        });
      }

      const userId = this.auth.user()?.id;
      if (userId) await this.persist(userId, subscription);
      this.hasSubscription.set(true);
    } catch (error: unknown) {
      console.error('Failed to register push subscription', error);
      this.hasSubscription.set(false);
    }
  }

  /**
   * Wait briefly for the service worker to register (registrationStrategy is
   * `registerWhenStable:30000`, so on a cold first load it can lag behind
   * sign-in; the timeout matches that cap).
   */
  private async waitForRegistration(): Promise<ServiceWorkerRegistration | undefined> {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    return Promise.race([
      navigator.serviceWorker.ready,
      new Promise<undefined>((resolve) =>
        setTimeout(() => resolve(undefined), TIMEOUTS.PUSH_REQUEST_MS),
      ),
    ]);
  }

  /** Upsert this device's row (idempotent — heals lost/rotated rows). */
  private async persist(userId: string, subscription: PushSubscription): Promise<void> {
    const json = subscription.toJSON();
    const keys = json.keys;
    const endpoint = json.endpoint;
    const p256dh = keys?.['p256dh'];
    const auth = keys?.['auth'];
    if (!endpoint || !p256dh || !auth) {
      throw new Error('Incomplete push subscription.');
    }
    const { error } = await this.supabase.client.from('push_subscriptions').upsert(
      {
        owner_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: navigator.userAgent.slice(0, 300),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'owner_id,endpoint' },
    );
    if (error) throw error;
  }
}

/** VAPID public key (base64url) → Uint8Array for `pushManager.subscribe`. */
function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
