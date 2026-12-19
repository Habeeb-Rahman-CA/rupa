import { WritableSignal } from '@angular/core';

/**
 * Runs an async save behind a shared `submitting` signal.
 *
 * Every save in the app is the same three moves: ignore a double-tap, hold the
 * button in its loading state while the request is in flight, and tell the user
 * what went wrong if it failed. They used to be spelled out by hand in nineteen
 * places, and the pairs drifted — two of them set the flag but never cleared it
 * when the request threw, which left the save button permanently disabled.
 *
 * `onError` receives whatever `work` threw. Omit it only when the caller is
 * prepared to handle the rejection itself: without a handler the error is
 * rethrown (after the flag is cleared) rather than swallowed.
 */
export async function withSubmit(
  submitting: WritableSignal<boolean>,
  work: () => Promise<void>,
  onError?: (error: unknown) => void,
): Promise<void> {
  // Already in flight — a second tap must not start a duplicate save.
  if (submitting()) return;
  submitting.set(true);
  try {
    await work();
  } catch (error: unknown) {
    if (!onError) throw error;
    onError(error);
  } finally {
    // Always clear, including on failure, so the button never sticks.
    submitting.set(false);
  }
}
