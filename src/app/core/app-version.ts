/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.1.11';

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
    title: 'Voice input in AI chat',
    body: 'Tap the mic in Rūpa Intelligence to speak your question instead of typing — it transcribes in English and sends it as a message.',
  },
  {
    title: 'Speak it, or hand it a bill',
    body: 'Quick add now leads with voice: tap to speak and the button takes over the whole row with a live waveform, then confirm what it heard. Uploading a bill sits right beside it when paper is easier than talking.',
  },
  {
    title: 'Payment mode in a single row',
    body: 'Cash or bank and the account picker now share one row — tap the left side to switch, choose the account on the right. The same control appears in quick add, voice preview, debts, money held, subscription renewals and wallet top-ups.',
  },
  {
    title: 'Categories on one swipeable line',
    body: 'Category chips scroll sideways instead of stacking into rows, so a long list no longer pushes the form down the screen.',
  },
];
