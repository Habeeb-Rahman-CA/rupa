import { getErrorMessage } from './error-utils';

describe('getErrorMessage', () => {
  it('passes a non-empty string through unchanged', () => {
    expect(getErrorMessage('Card already exists')).toBe('Card already exists');
  });

  it('trims a string message', () => {
    expect(getErrorMessage('  network is offline  ')).toBe('network is offline');
  });

  it('reads .message off an Error', () => {
    expect(getErrorMessage(new Error('duplicate key'))).toBe('duplicate key');
  });

  it('reads .message off a plain object, as Supabase errors are', () => {
    expect(getErrorMessage({ message: 'invalid credentials' })).toBe('invalid credentials');
  });

  it('trims the extracted message', () => {
    expect(getErrorMessage({ message: '  quota exceeded  ' })).toBe('quota exceeded');
  });

  it('ignores an empty .message and falls back', () => {
    expect(getErrorMessage(new Error(''), 'Couldn’t save.')).toBe('Couldn’t save.');
  });

  it('falls back for values with no readable message', () => {
    expect(getErrorMessage(42, 'Couldn’t save.')).toBe('Couldn’t save.');
    expect(getErrorMessage(null, 'Couldn’t save.')).toBe('Couldn’t save.');
    expect(getErrorMessage(undefined, 'Couldn’t save.')).toBe('Couldn’t save.');
    expect(getErrorMessage({}, 'Couldn’t save.')).toBe('Couldn’t save.');
  });

  it('uses the generic fallback when none is supplied', () => {
    expect(getErrorMessage(null)).toBe('An unexpected error occurred.');
  });
});
