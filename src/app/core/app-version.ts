/**
 * Single source of truth for the app version shown in the UI.
 * Bump this together with `package.json` when releasing.
 */
export const APP_VERSION = '1.2.5';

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
    title: 'Seamless session refresh',
    body: 'Expired logins now renew silently in the background — any request that hits a stale token refreshes and retries automatically. If the session can no longer be renewed, you are taken straight to the login page instead of an empty dashboard.',
  },
  {
    title: 'Transaction origin badges',
    body: 'Every entry in the transaction list now shows a small tag naming what it is — TXN for regular entries, DEBT, TRANSFER, WALLET, SUBSCRIPTION or OPENING — so a list read weeks later is never confusing.',
  },
  {
    title: 'Quick add: inline new category',
    body: 'Adding a new category right from the quick-add sheet — type the name in place, confirm, and it is created and selected instantly.',
  },
  {
    title: 'Password reset',
    body: 'Fixes the password reset link — it now opens a page to set a new password, then takes you to log in with it.',
  },
  {
    title: 'Export & import',
    body: 'Export all your data to a single .xlsx workbook (one sheet per table plus a Meta sheet) and import it into a fresh account to fully restore the old account’s data. AI chat history, app settings, device-bound push data and audit logs are not included.',
  },
];
