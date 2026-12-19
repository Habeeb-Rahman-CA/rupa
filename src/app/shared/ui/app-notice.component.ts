import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

export type NoticeType = 'info' | 'error' | 'warning';

/**
 * Single shared notice banner (info | error | warning).
 *
 * Replaces the hand-rolled `.notice` / `.save-error` / `.error-notice` boxes
 * that were duplicated across dialogs and sheets. `icon` is optional — omit it
 * for inline error text (the old `.field-error` look without the box padding
 * is not reproduced; callers that want plain text should project it directly).
 */
@Component({
  selector: 'app-notice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div
      class="notice"
      [class.notice--error]="type() === 'error'"
      [class.notice--warning]="type() === 'warning'"
      [attr.role]="type() === 'info' ? null : 'alert'"
    >
      @if (icon()) {
        <lucide-icon class="notice-icon" [name]="icon() ?? undefined" aria-hidden="true" />
      }
      <span class="notice-message">{{ message() }}</span>
    </div>
  `,
  styles: [
    `
      .notice {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 12px;
        font-size: 12px;
        line-height: 1.35;
      }
      .notice-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 auto;
      }
      .notice {
        background: var(--app-accent-soft);
        color: var(--app-ink-muted);
      }
      .notice--error {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .notice--warning {
        background: var(--app-savings-soft);
        color: var(--app-savings);
      }
    `,
  ],
})
export class AppNoticeComponent {
  readonly type = input<NoticeType>('info');
  readonly icon = input<string | null>(null);
  readonly message = input<string | null>(null);
}
