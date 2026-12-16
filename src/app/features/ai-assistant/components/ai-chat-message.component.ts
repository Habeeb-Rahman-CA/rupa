import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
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
      [class.is-error]="isError()"
      [attr.role]="isError() ? 'alert' : null"
    >
      <div class="avatar" aria-hidden="true">
        @if (message().role === 'user') {
          <lucide-icon name="user" />
        } @else {
          <img class="avatar-logo" [src]="logo()" alt="" />
        }
      </div>

      <div class="bubble">
        @if (isError()) {
          <div class="error-row">
            <lucide-icon name="alert-circle" class="error-icon" aria-hidden="true" />
            <p class="content">
              <span class="content-text" [textContent]="message().content"></span>
            </p>
          </div>
          <div class="error-foot">
            <button type="button" class="dismiss-btn" (click)="dismiss.emit()">Dismiss</button>
          </div>
        } @else {
          <p class="content">
            <span class="content-text" [textContent]="message().content"></span>
            @if (isStreaming()) {
              <span class="stream-cursor" aria-hidden="true"></span>
            }
          </p>
          @if (!isStreaming()) {
            <time class="time">{{ time(message().createdAt) }}</time>
          }
        }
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
        overflow-wrap: anywhere;
        font-size: 14px;
        line-height: 1.5;
        color: var(--app-ink);
      }
      .content-text {
        white-space: pre-wrap;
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
      .msg.is-error .bubble {
        background: var(--app-negative-soft);
        border-color: color-mix(in srgb, var(--app-negative) 28%, transparent);
      }
      .msg.is-error .content {
        color: var(--app-negative);
      }
      .error-row {
        display: flex;
        align-items: flex-start;
        gap: 8px;
      }
      .error-icon {
        width: 16px;
        height: 16px;
        margin-top: 2px;
        flex: 0 0 auto;
        color: var(--app-negative);
      }
      .error-foot {
        margin-top: 6px;
        display: flex;
        justify-content: flex-end;
      }
      .dismiss-btn {
        border: none;
        padding: 0;
        background: none;
        font: inherit;
        font-size: 11px;
        font-weight: 600;
        color: var(--app-negative);
        cursor: pointer;
        opacity: 0.85;
      }
      .dismiss-btn:hover {
        opacity: 1;
        text-decoration: underline;
      }
      .stream-cursor {
        display: inline-block;
        width: 2px;
        height: 1em;
        margin-left: 2px;
        vertical-align: -0.15em;
        background: var(--app-accent);
        border-radius: 1px;
        animation: stream-blink 0.9s steps(2, start) infinite;
      }
      @keyframes stream-blink {
        to {
          opacity: 0;
        }
      }
    `,
  ],
})
export class AiChatMessageComponent {
  readonly message = input.required<ChatMessageView>();
  readonly isError = input(false);
  readonly isStreaming = input(false);
  readonly dismiss = output<void>();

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
