import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

import { ThemeService } from '../../../core/services/theme.service';

/** What the assistant page feeds a single chat bubble. */
export interface ChatMessageView {
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

/**
 * One chat bubble: avatar (user vs bot), the message body and a timestamp.
 * Purely presentational — the conversation state lives in
 * `AiFinancialAssistantService`.
 */
@Component({
  selector: 'app-ai-chat-message',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div
      class="msg"
      [class.is-user]="message().role === 'user'"
      [class.is-assistant]="message().role !== 'user'"
    >
      <div class="avatar" aria-hidden="true">
        @if (message().role === 'user') {
          <lucide-icon name="user" />
        } @else {
          <img class="avatar-logo" [src]="logo()" alt="" />
        }
      </div>

      <div class="bubble">
        <p class="content">{{ message().content }}</p>
        <time class="time">{{ time(message().createdAt) }}</time>
      </div>
    </div>
  `,
  styles: [
    `
      .msg {
        display: flex;
        gap: 10px;
        align-items: flex-start;
        padding: 8px 0;
      }
      .msg.is-user {
        flex-direction: row-reverse;
      }

      .avatar {
        width: 32px;
        height: 32px;
        flex: 0 0 auto;
        border-radius: 999px;
        display: grid;
        place-items: center;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .is-user .avatar {
        background: var(--app-accent);
        color: var(--app-ink-inverse);
      }
      .avatar lucide-icon {
        width: 16px;
        height: 16px;
      }
      .avatar img {
        width: 18px;
        height: 18px;
        object-fit: contain;
        border-radius: 6px;
      }

      .bubble {
        max-width: min(78%, 560px);
        padding: 10px 14px;
        border-radius: var(--app-radius-md);
        background: var(--app-surface);
        border: 1px solid var(--app-hairline);
        box-shadow: var(--app-shadow-sm);
      }
      .is-user .bubble {
        background: var(--app-accent-soft);
        border-color: transparent;
      }

      .content {
        margin: 0;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: 14px;
        line-height: 1.5;
        color: var(--app-ink);
      }

      .time {
        display: block;
        margin-top: 6px;
        font-size: 11px;
        color: var(--app-ink-subtle);
      }
      .is-user .time {
        text-align: right;
      }
    `,
  ],
})
export class AiChatMessageComponent {
  readonly message = input.required<ChatMessageView>();

  private readonly theme = inject(ThemeService);
  /** Themed assistant avatar — swaps artwork with the color scheme. */
  readonly logo = this.theme.biletLogo;

  /** `HH:MM` of the message in the viewer's local timezone. */
  time(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
}
