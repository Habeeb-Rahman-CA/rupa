/**
 * Central error parsing utility.
 * Safely extracts a human-readable error message from an unknown thrown error.
 *
 * This is the only name for this job: it used to be exported as `errorText`
 * and `errText` too, which let the same helper drift under three spellings
 * across the app. Always import `getErrorMessage`.
 */
export function getErrorMessage(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (typeof err === 'string' && err.trim().length > 0) {
    return err;
  }
  if (err && typeof err === 'object') {
    if ('message' in err && typeof (err as { message: unknown }).message === 'string') {
      const msg = (err as { message: string }).message.trim();
      if (msg.length > 0) return msg;
    }
  }
  return fallback;
}
