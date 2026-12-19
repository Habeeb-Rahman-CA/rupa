import { TestBed } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';

describe('SupabaseService', () => {
  let service: SupabaseService;
  let fetchSpy: jasmine.Spy;

  const rejected = (message: string): Response =>
    new Response(JSON.stringify({ message, code: 'PGRST301', details: null, hint: null }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });

  const rows = (): Response =>
    new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });

  beforeEach(() => {
    // A session left behind by another spec would make GoTrue fire its own
    // recovery refresh through the same spy and skew the call counts.
    window.localStorage.removeItem('rupa-auth');
    TestBed.configureTestingModule({ providers: [SupabaseService] });
    service = TestBed.inject(SupabaseService);
    fetchSpy = spyOn(window, 'fetch');
  });

  it('refreshes once and replays a request the server rejected for clock skew', async () => {
    fetchSpy.and.returnValues(rejected('JWT issued at future'), rows());
    const refresh = jasmine.createSpy('refresh').and.resolveTo('fresh-access-token');
    service.registerRefreshHandler(refresh);

    const { data, error } = await service.client.from('transactions').select();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const replay = fetchSpy.calls.argsFor(1)[1] as RequestInit;
    expect(new Headers(replay.headers).get('Authorization')).toBe('Bearer fresh-access-token');
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it('refreshes and replays an expired-JWT rejection the same way', async () => {
    fetchSpy.and.returnValues(rejected('JWT expired'), rows());
    service.registerRefreshHandler(() => Promise.resolve('fresh-access-token'));

    const { data, error } = await service.client.from('transactions').select();

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it('leaves every other 401 alone', async () => {
    fetchSpy.and.returnValue(rejected('new row violates row-level security policy'));
    const refresh = jasmine.createSpy('refresh').and.resolveTo('fresh-access-token');
    service.registerRefreshHandler(refresh);

    const { error } = await service.client.from('transactions').select();

    expect(refresh).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(error?.message).toContain('row-level security');
  });

  it('returns the original rejection when the refresh itself fails', async () => {
    fetchSpy.and.returnValue(rejected('JWT issued at future'));
    const refresh = jasmine.createSpy('refresh').and.resolveTo(null);
    service.registerRefreshHandler(refresh);

    const { error } = await service.client.from('transactions').select();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(error?.message).toBe('JWT issued at future');
  });

  it('never refreshes for GoTrue endpoints — refreshing is itself a GoTrue call', async () => {
    fetchSpy.and.returnValue(rejected('JWT expired'));
    const refresh = jasmine.createSpy('refresh').and.resolveTo('fresh-access-token');
    service.registerRefreshHandler(refresh);

    const { error } = await service.client.auth.signInWithPassword({
      email: 'a@example.com',
      password: 'pw',
    });

    expect(error).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('passes every 401 through untouched when no refresh handler is registered', async () => {
    fetchSpy.and.returnValue(rejected('JWT issued at future'));

    const { error } = await service.client.from('transactions').select();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(error?.message).toContain('JWT issued at future');
  });
});
