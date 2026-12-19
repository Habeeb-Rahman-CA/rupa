/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.4.2';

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
    title: 'Interactive Cards & Wallets',
    body: 'Tap any bank card or wallet to flip it over for quick edit and delete options, enjoy a cleaner balance-first card design, and customize card, wallet, and subscription details right on the preview.',
  },
  {
    title: 'Custom Category Icons & Modern Colors',
    body: 'Pick from 20 icons and a fresh color palette for your categories and profile avatar, with your avatar now shown in the top bar.',
  },
  {
    title: 'Smoother Animations & Cleaner Controls',
    body: 'Added a smooth light/dark theme transition, slide-up sheets, refreshed dropdowns and date pickers, collapsible history lists, and a cleaner voice entry preview.',
  },
  {
    title: 'Fixes & Reliability',
    body: 'Fixed voice recording controls and live recording wave, loading indicators across the app, and added the ability to delete empty wallets.',
  },
];
