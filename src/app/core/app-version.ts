/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.6';

/**
 * A build tag included alongside the version in some diagnostic surfaces
 * (e.g. footer, debug reports). Kept simple — a semver-ish channel.
 */
export const APP_CHANNEL: 'stable' | 'beta' | 'dev' = 'stable';

/**
 * Human-readable changelog for the current release.
 *
 * EDIT THIS LIST whenever you bump APP_VERSION. Each entry is shown in the
 * PWA update banner and the settings version section so users understand
 * what changed before they reload.
 */
export interface ReleaseNote {
  title: string;
  body?: string;
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    title: 'Dashboard refresh & offline status',
    body: 'Pull-to-refresh button and offline indicator keep you in sync with your latest data.',
  },
  {
    title: 'Budget category rollover tracking',
    body: 'Changed budget categories are now marked as “Uncategorized Savings” so rolled budgets stay easy to track.',
  },
  {
    title: 'Push notification improvements',
    body: 'Notifications are more reliable, and test notifications no longer stack on top of each other.',
  },
];
