/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.2';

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
    title: 'Update banner',
    body: 'See what’s new and tap Reload Now when a new version is ready.',
  },
];
