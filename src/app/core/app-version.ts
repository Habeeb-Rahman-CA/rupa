/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.3';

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
    title: 'Live data everywhere',
    body: 'Add or delete a transaction and it shows up on every page — no refresh needed.',
  },
  {
    title: 'Card balances stay in sync',
    body: 'Your card balance updates right after a transaction — no reload required.',
  },
  {
    title: 'No duplicate saves',
    body: 'Retrying a save won’t create a duplicate transaction.',
  },
  {
    title: 'Safer category deletion',
    body: 'Cannot delete a category still used by transactions or budgets.',
  },
  {
    title: 'Stable transaction scrolling',
    body: 'Load more on scroll no longer skips or repeats rows.',
  },
  {
    title: 'Secure login redirect',
    body: 'After login, you can only be sent to app pages — not external links.',
  },
  {
    title: 'App lock clears data',
    body: 'Financial data is wiped from memory when the app locks.',
  },
  {
    title: 'Stronger MPIN',
    body: 'MPIN is now 6 digits with stronger hashing.',
  },
];
