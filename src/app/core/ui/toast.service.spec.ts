import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';

import { ToastService } from './toast.service';
import { SNACKBAR_DURATION } from './snackbar-durations';

describe('ToastService', () => {
  let service: ToastService;
  let open: jasmine.Spy;

  /** The ref `show()` hands back, so callers can subscribe to the action. */
  const ref = {} as ReturnType<ToastService['show']>;

  beforeEach(() => {
    open = jasmine.createSpy('open').and.returnValue(ref);
    TestBed.configureTestingModule({
      providers: [{ provide: MatSnackBar, useValue: { open } }],
    });
    service = TestBed.inject(ToastService);
  });

  it('shows confirmations briefly and without an action button', () => {
    service.success('Person added.');

    expect(open).toHaveBeenCalledWith('Person added.', undefined, {
      duration: SNACKBAR_DURATION.SHORT,
    });
  });

  it('shows neutral information for the default duration', () => {
    service.info('Add at least two bank accounts first.');

    expect(open).toHaveBeenCalledWith('Add at least two bank accounts first.', undefined, {
      duration: SNACKBAR_DURATION.DEFAULT,
    });
  });

  it('holds warnings longer than plain information', () => {
    service.warn('Please wait 42s before requesting another reset link.');

    expect(open).toHaveBeenCalledWith(
      'Please wait 42s before requesting another reset link.',
      undefined,
      { duration: SNACKBAR_DURATION.LONG },
    );
    expect(SNACKBAR_DURATION.LONG).toBeGreaterThan(SNACKBAR_DURATION.DEFAULT);
  });

  it('unwraps an Error to its message and offers a way to dismiss it', () => {
    service.error(new Error('duplicate key'), 'Couldn’t save.');

    expect(open).toHaveBeenCalledWith('duplicate key', 'Dismiss', {
      duration: SNACKBAR_DURATION.ERROR,
    });
  });

  it('reads a plain object with a message property', () => {
    service.error({ message: '  quota exceeded  ' }, 'Couldn’t save.');

    expect(open).toHaveBeenCalledWith('quota exceeded', 'Dismiss', {
      duration: SNACKBAR_DURATION.ERROR,
    });
  });

  it('falls back when the error carries no readable message', () => {
    service.error(42, 'Couldn’t save — please try again.');

    expect(open).toHaveBeenCalledWith('Couldn’t save — please try again.', 'Dismiss', {
      duration: SNACKBAR_DURATION.ERROR,
    });
  });

  it('passes an already-human message straight through', () => {
    service.error('Card already exists');

    expect(open).toHaveBeenCalledWith('Card already exists', 'Dismiss', {
      duration: SNACKBAR_DURATION.ERROR,
    });
  });

  it('uses the generic fallback when none is supplied', () => {
    service.error(null);

    expect(open).toHaveBeenCalledWith('Something went wrong.', 'Dismiss', {
      duration: SNACKBAR_DURATION.ERROR,
    });
  });

  it('lets callers pick a custom action and duration', () => {
    const result = service.show('Reload app now?', { action: 'Reload', duration: 5000 });

    expect(open).toHaveBeenCalledWith('Reload app now?', 'Reload', { duration: 5000 });
    expect(result).toBe(ref);
  });

  it('defaults show() to the standard duration when none is given', () => {
    service.show('Done');

    expect(open).toHaveBeenCalledWith('Done', undefined, {
      duration: SNACKBAR_DURATION.DEFAULT,
    });
  });
});
