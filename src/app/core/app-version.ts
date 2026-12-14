/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.9';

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
    title: 'Quick add: one-tap suggestions',
    body: 'The add-transaction sheet now suggests your two most-used categories for the tab you are on. Tap one to fill in its amount and category, then adjust it and save.',
  },
  {
    title: 'Categories ordered by real use',
    body: 'Category suggestions are now listed by how often you actually use them, so the one you need sits closer to the top.',
  },
  {
    title: 'Save button always in reach',
    body: 'Save and Cancel stay pinned to the bottom of every bottom sheet, so they are reachable even in the longest forms.',
  },
  {
    title: 'Sheets fit your screen',
    body: 'Bottom sheets now open at a fixed full width on phones, so every sheet looks the same no matter how much is inside it.',
  },
];
