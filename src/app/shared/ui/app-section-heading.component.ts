import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

/**
 * Shared card/section heading with optional micro-label eyebrow, title,
 * trailing icon, and right-aligned action slot (`<ng-content />`).
 */
@Component({
  selector: 'app-section-heading',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div class="section-heading">
      <div class="section-heading__copy">
        @if (eyebrow()) {
          <span class="micro-label">{{ eyebrow() }}</span>
        }
        <h2>{{ title() }}</h2>
      </div>
      <div class="section-heading__trailing">
        <ng-content />
        @if (icon()) {
          <lucide-icon class="section-heading__icon" [name]="icon()!" aria-hidden="true" />
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .section-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 14px;
      }
      .section-heading__copy {
        min-width: 0;
      }
      .section-heading h2 {
        margin: 2px 0 0;
        color: var(--app-ink);
        font-size: 15px;
        font-weight: 700;
      }
      .section-heading__trailing {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex: 0 0 auto;
      }
      .section-heading__icon {
        color: var(--app-ink-subtle);
      }
    `,
  ],
})
export class AppSectionHeadingComponent {
  readonly title = input.required<string>();
  readonly eyebrow = input<string | null>(null);
  readonly icon = input<string | null>(null);
}
