/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.2.1';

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
    title: 'Confirm several changes at once',
    body: 'Ask Rūpa Intelligence for multiple changes in one go — like adding four categories — and it now prepares them together as a single card you confirm with one tap.',
  },
];
