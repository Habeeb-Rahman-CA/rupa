import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { Router } from '@angular/router';

import { PageHeaderComponent } from '@shared/ui/page-header.component';
import { OverlayService } from '@core/ui/overlay.service';
import { AppLockCardComponent } from './app-lock-card.component';

/**
 * App Lock (MPIN) configuration — reached from the Settings menu item.
 * Disabled by default; the user opts in here.
 */
@Component({
  selector: 'app-app-lock-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeaderComponent, AppLockCardComponent],
  template: `
    <app-page-header title="App lock" subtitle="Protect rūpa with a 6-digit MPIN" />
    <app-lock-card [showIcon]="true" [showSubtitle]="true" />
  `,
})
export class AppLockPage {
  private readonly overlays = inject(OverlayService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const redirectBack = () => {
      this.overlays.dismissSheet();
      void this.router.navigate(['/settings'], { replaceUrl: true });
    };
    window.addEventListener('popstate', redirectBack);
    this.destroyRef.onDestroy(() => window.removeEventListener('popstate', redirectBack));
  }
}
