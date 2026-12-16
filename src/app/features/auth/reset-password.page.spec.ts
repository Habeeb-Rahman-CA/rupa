import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { importProvidersFrom } from '@angular/core';
import { Router } from '@angular/router';

import { LucideAngularModule } from 'lucide-angular';

import { ResetPasswordPage } from './reset-password.page';
import { AuthService } from '../../core/services/auth.service';
import { APP_ICONS } from '../../shared/lucide-icons';

describe('ResetPasswordPage', () => {
  let updatePassword: jasmine.Spy;
  let navigateByUrl: jasmine.Spy;
  let signOut: jasmine.Spy;

  /** Builds the page against a mocked auth/-router pair. */
  function build(user: { email: string } | null): ComponentFixture<ResetPasswordPage> {
    updatePassword = jasmine.createSpy('updatePassword').and.resolveTo({ error: null });
    navigateByUrl = jasmine.createSpy('navigateByUrl').and.resolveTo(true);
    signOut = jasmine.createSpy('signOut').and.resolveTo(undefined);

    TestBed.configureTestingModule({
      imports: [ResetPasswordPage],
      providers: [
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        {
          provide: AuthService,
          useValue: {
            whenReady: Promise.resolve(),
            user: () => user,
            updatePassword,
            signOut,
          },
        },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });

    const fixture = TestBed.createComponent(ResetPasswordPage);
    fixture.detectChanges();
    return fixture;
  }

  function textOf(fixture: { nativeElement: Element }): string {
    return fixture.nativeElement.textContent ?? '';
  }

  it('shows the invalid-link state when no recovery session exists', fakeAsync(() => {
    const fixture = build(null);
    tick(); // let whenReady + ngOnInit settle
    fixture.detectChanges();

    const text = textOf(fixture);
    expect(text).toContain('invalid or has expired');
    expect(text).toContain('Back to log in');
    expect(updatePassword).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  }));

  it('confirms which email the password is being changed for', fakeAsync(() => {
    const fixture = build({ email: 'sam@example.com' });
    tick();
    fixture.detectChanges();

    const text = textOf(fixture);
    expect(text).toContain('Changing password for');
    expect(text).toContain('sam@example.com');
    expect(text).toContain('Reset password');
  }));

  it('blocks a short or mismatched password before calling Supabase', fakeAsync(() => {
    const fixture = build({ email: 'sam@example.com' });
    tick();
    fixture.detectChanges();

    const page = fixture.componentInstance;
    page.password.set('short');
    page.confirm.set('different');
    fixture.detectChanges();

    void page.submit();
    tick();
    fixture.detectChanges();

    expect(page.canSubmit()).toBeFalse();
    expect(updatePassword).not.toHaveBeenCalled();
    const text = textOf(fixture);
    expect(text).toContain('At least 6 characters');
    expect(text).toContain('match');
    expect(navigateByUrl).not.toHaveBeenCalled();
  }));

  it('resets the password, shows the changed message, then signs out to the login form', fakeAsync(() => {
    const fixture = build({ email: 'sam@example.com' });
    tick();
    fixture.detectChanges();

    const page = fixture.componentInstance;
    page.password.set('secret-12');
    page.confirm.set('secret-12');
    fixture.detectChanges();

    void page.submit();
    tick(); // updatePassword resolves
    fixture.detectChanges();

    expect(updatePassword).toHaveBeenCalledWith('secret-12');
    const text = textOf(fixture);
    expect(text).toContain('Your password has been changed');
    expect(text).toContain('log in again with your new password');
    expect(signOut).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled(); // the message comes first

    tick(2000); // read-the-message timer
    flushMicrotasks(); // signOut settles → navigation
    expect(signOut).toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/login?reset=1', { replaceUrl: true });
  }));

  it('maps an expired-session failure to friendly copy', fakeAsync(() => {
    updatePassword.and.resolveTo({ error: { message: 'JWT expired', status: 401 } });
    const fixture = build({ email: 'sam@example.com' });
    tick();
    fixture.detectChanges();

    const page = fixture.componentInstance;
    page.password.set('secret-12');
    page.confirm.set('secret-12');

    void page.submit();
    tick();
    fixture.detectChanges();

    const text = textOf(fixture);
    expect(text).toContain('reset link has expired');
    expect(text).not.toContain('JWT');
    expect(page.done()).toBeFalse();
    expect(navigateByUrl).not.toHaveBeenCalled();
  }));
});
