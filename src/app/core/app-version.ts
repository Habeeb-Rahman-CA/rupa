/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.5';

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
    title: 'Safer transactions',
    body: 'Bank expenses can’t overdraw your account. Linked accounts, categories, wallets, and people can’t be deleted if they have related data.',
  },
  {
    title: 'Clearer errors',
    body: 'Camera permission, push setup, insufficient funds, duplicate people, and invalid profile values now show friendly messages instead of failing silently.',
  },
  {
    title: 'Better reports',
    body: 'Bank spend vs cash is split out, wallets below minimum balance are flagged, and uncategorized savings show separately.',
  },
];
