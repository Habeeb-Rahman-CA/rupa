import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

/** Minimal target for the auto-logout redirect — a real route so the
 *  navigation never fails with "Cannot match any routes". */
@Component({ standalone: true, template: '' })
class LoginRouteStub {}

describe('AuthService', () => {
  let service: AuthService;
  let mockSupabase: any;

  beforeEach(() => {
    mockSupabase = {
      registerRefreshHandler: jasmine.createSpy('registerRefreshHandler'),
      client: {
        auth: {
          getSession: jasmine
            .createSpy()
            .and.resolveTo({ data: { session: { user: { id: 'u1' } } }, error: null }),
          refreshSession: jasmine
            .createSpy()
            .and.resolveTo({ data: null, error: { message: 'Failed to fetch', status: 0 } }),
          onAuthStateChange: jasmine
            .createSpy()
            .and.returnValue({ data: { subscription: { unsubscribe: jasmine.createSpy() } } }),
          signOut: jasmine.createSpy().and.resolveTo({ error: null }),
          resetPasswordForEmail: jasmine.createSpy().and.resolveTo({ data: {}, error: null }),
          updateUser: jasmine.createSpy().and.resolveTo({ data: { user: {} }, error: null }),
        },
      },
    };

    TestBed.configureTestingModule({
      providers: [
        AuthService,
        { provide: SupabaseService, useValue: mockSupabase },
        provideRouter([{ path: 'login', component: LoginRouteStub }]),
      ],
    });

    service = TestBed.inject(AuthService);
  });

  it('should NOT sign out when session refresh fails due to network offline / fetch error', async () => {
    await service.whenReady;
    expect(service.isAuthenticated()).toBe(true);

    // Trigger refreshIfPossible with network error mock
    await service.refreshIfPossible();

    // Session should remain active!
    expect(service.isAuthenticated()).toBe(true);
    expect(mockSupabase.client.auth.signOut).not.toHaveBeenCalled();
  });

  it('should sign out when session refresh fails due to invalid/revoked token (e.g. 400 invalid_grant)', async () => {
    await service.whenReady;
    expect(service.isAuthenticated()).toBe(true);

    mockSupabase.client.auth.refreshSession.and.resolveTo({
      data: null,
      error: { message: 'Invalid Refresh Token', status: 400 },
    });

    await service.refreshIfPossible();

    expect(mockSupabase.client.auth.signOut).toHaveBeenCalled();
  });

  it('redirects to /login the moment an active session ends', async () => {
    await service.whenReady;
    expect(service.isAuthenticated()).toBeTrue();

    const router = TestBed.inject(Router);
    const navSpy = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    TestBed.flushEffects();

    await service.signOut();
    TestBed.flushEffects();

    expect(navSpy).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('stays silent when the app boots without a session', async () => {
    // Fresh testing module with no stored session — the exact state every
    // logged-out visitor starts in. The redirect must not fire; route
    // handling belongs to authGuard.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        {
          provide: SupabaseService,
          useValue: {
            ...mockSupabase,
            client: {
              auth: {
                ...mockSupabase.client.auth,
                getSession: jasmine
                  .createSpy('getSession')
                  .and.resolveTo({ data: { session: null }, error: null }),
              },
            },
          },
        },
        provideRouter([{ path: 'login', component: LoginRouteStub }]),
      ],
    });
    const fresh = TestBed.inject(AuthService);
    await fresh.whenReady;

    const navSpy = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    TestBed.flushEffects();

    expect(fresh.isAuthenticated()).toBeFalse();
    expect(navSpy).not.toHaveBeenCalled();
  });

  it('registers its refresh handler with the Supabase fetch wrapper', async () => {
    await service.whenReady;

    expect(mockSupabase.registerRefreshHandler).toHaveBeenCalled();
    const handler = mockSupabase.registerRefreshHandler.calls.mostRecent().args[0];
    expect(typeof handler).toBe('function');
  });

  it('returns the new access token after a successful refresh', async () => {
    await service.whenReady;

    mockSupabase.client.auth.refreshSession.and.resolveTo({
      data: { session: { access_token: 'fresh-token', user: { id: 'u1' } } },
      error: null,
    });

    const token = await service.refreshIfPossible();

    expect(token).toBe('fresh-token');
    expect(mockSupabase.client.auth.signOut).not.toHaveBeenCalled();
  });

  it('returns null when the refresh fails transiently and keeps the session', async () => {
    await service.whenReady;

    const token = await service.refreshIfPossible();

    expect(token).toBeNull();
    expect(service.isAuthenticated()).toBe(true);
    expect(mockSupabase.client.auth.signOut).not.toHaveBeenCalled();
  });

  it('sends password-reset links to the reset-password page', async () => {
    await service.sendPasswordReset('sam@example.com');

    expect(mockSupabase.client.auth.resetPasswordForEmail).toHaveBeenCalledWith('sam@example.com', {
      redirectTo: jasmine.stringMatching(/\/reset-password$/),
    });
  });

  it('updates the password through Supabase and passes errors back', async () => {
    const { error } = await service.updatePassword('new-secret-1');

    expect(error).toBeNull();
    expect(mockSupabase.client.auth.updateUser).toHaveBeenCalledWith({
      password: 'new-secret-1',
    });

    mockSupabase.client.auth.updateUser.and.resolveTo({
      data: null,
      error: { message: 'New password should be different from the old one.', status: 422 },
    });
    const { error: second } = await service.updatePassword('new-secret-1');

    expect(second).toEqual(
      jasmine.objectContaining({ message: 'New password should be different from the old one.' }),
    );
  });
});
