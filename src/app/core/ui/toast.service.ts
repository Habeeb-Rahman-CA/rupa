import { Injectable, inject } from '@angular/core';
import { MatSnackBar, MatSnackBarRef, TextOnlySnackBar } from '@angular/material/snack-bar';

import { getErrorMessage } from '../../shared/utils/error-utils';
import { SNACKBAR_DURATION } from './snackbar-durations';

/** Overrides for the low-level {@link ToastService.show} escape hatch. */
export interface ToastOptions {
  /** Action button label, e.g. `'Dismiss'`. Omit for a plain toast. */
  action?: string;
  /** Milliseconds on screen. Defaults to the semantic duration of the caller. */
  duration?: number;
}

/**
 * Every toast in the app goes through this service so that duration, the
 * error action and error unwrapping are decided in one place instead of being
 * re-typed at ~100 call sites.
 *
 * Before this existed each feature spelled out `snack.open(getErrorMessage(e,
 * '…'), 'Dismiss', { duration: 4000 })` by hand — 88 raw `duration` literals
 * and 40 copies of the `'Dismiss'` label — and the failure fallbacks drifted
 * apart.
 *
 * Usage:
 *   toast.success('Person added.');
 *   toast.info('Add at least two bank accounts first.');
 *   toast.error(e, 'Couldn’t save — please try again.');
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly snack = inject(MatSnackBar);

  /** Confirmation after a successful mutation. */
  success(message: string): void {
    this.snack.open(message, undefined, { duration: SNACKBAR_DURATION.SHORT });
  }

  /** Neutral, non-urgent information the user asked for. */
  info(message: string): void {
    this.snack.open(message, undefined, { duration: SNACKBAR_DURATION.DEFAULT });
  }

  /**
   * Something the user should know before acting — a cooldown, a missing
   * prerequisite, a voice input that is unavailable. Not a failure, so there
   * is no Dismiss button, but it stays up longer than plain info.
   */
  warn(message: string): void {
    this.snack.open(message, undefined, { duration: SNACKBAR_DURATION.LONG });
  }

  /**
   * Failure message. Unwraps the thrown error to a human-readable string —
   * a raw `Error.message` or an HTTP body would be noise here — and always
   * offers a way to dismiss it, because error toasts sit on screen longest.
   */
  error(err: unknown, fallback = 'Something went wrong.'): void {
    this.snack.open(getErrorMessage(err, fallback), 'Dismiss', {
      duration: SNACKBAR_DURATION.ERROR,
    });
  }

  /**
   * Escape hatch for toasts that need a custom action or duration
   * (PWA update prompts, validation hints, multi-error summaries).
   * Returns the ref so the caller can react to the action button.
   */
  show(message: string, options: ToastOptions = {}): MatSnackBarRef<TextOnlySnackBar> {
    return this.snack.open(message, options.action, {
      duration: options.duration ?? SNACKBAR_DURATION.DEFAULT,
    });
  }
}
