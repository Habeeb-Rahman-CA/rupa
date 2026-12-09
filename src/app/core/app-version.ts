/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.4';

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
    title: 'Bug fixes',
    body: 'Password reset no longer leaks email existence. Session restore no longer signs you out on network errors. Bank/wallet/person deletion blocked when linked data exists. Subscription-linked transactions can’t be deleted directly. Budget thresholds validated before save.',
  },
  {
    title: 'Optimized',
    body: 'Session restore retries on transient errors. Money-held delete reconciles balance from server on failure. Interest disposal is now atomic (all-or-nothing). Push notifications cleaned up on sign-out.',
  },
];
