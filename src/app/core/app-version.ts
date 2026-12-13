/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.8';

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
    title: 'Voice input: pick your bank account',
    body: 'Entries added by voice now let you choose Cash or a bank account before saving, instead of always being recorded as cash.',
  },
  {
    title: 'Voice input: income stays income',
    body: 'Spoken income is saved as income again (it was being recorded as an expense), and income categories now show up when picking a category.',
  },
  {
    title: 'Voice input: corrections understood',
    body: 'Self-corrections like "no, sorry, food category" now land on the right entry with the right category.',
  },
];
