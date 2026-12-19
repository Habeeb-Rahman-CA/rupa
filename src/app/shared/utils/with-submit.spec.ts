import { signal } from '@angular/core';

import { withSubmit } from './with-submit';

describe('withSubmit', () => {
  it('clears the flag after the work succeeds', async () => {
    const submitting = signal(false);

    await withSubmit(submitting, async () => {});

    expect(submitting()).toBeFalse();
  });

  it('clears the flag after the work fails, so the button never sticks', async () => {
    const submitting = signal(false);

    await expectAsync(
      withSubmit(
        submitting,
        async () => {
          throw new Error('network down');
        },
        (error) => expect((error as Error).message).toBe('network down'),
      ),
    ).toBeResolvedTo(undefined);

    expect(submitting()).toBeFalse();
  });

  it('sets the flag while the work is in flight', async () => {
    const submitting = signal(false);
    let seenDuringWork: boolean | null = null;

    await withSubmit(submitting, async () => {
      seenDuringWork = submitting();
    });

    expect(seenDuringWork).toBeTrue();
  });

  it('ignores a second tap while a save is already running', async () => {
    const submitting = signal(true);
    let started = 0;

    await withSubmit(submitting, async () => {
      started++;
    });

    expect(started).toBe(0);
    expect(submitting()).toBeTrue();
  });

  it('rethrows instead of swallowing when no handler is given', async () => {
    const submitting = signal(false);

    await expectAsync(
      withSubmit(submitting, async () => {
        throw new Error('boom');
      }),
    ).toBeRejectedWithError('boom');

    // The flag is cleared even though the error escaped.
    expect(submitting()).toBeFalse();
  });

  it('does not clear a flag it did not set', async () => {
    const submitting = signal(true);
    let ran = false;

    // Pre-empted by an in-flight save: the caller's flag must survive.
    await withSubmit(submitting, async () => {
      ran = true;
    });

    expect(ran).toBeFalse();
    expect(submitting()).toBeTrue();
  });
});
