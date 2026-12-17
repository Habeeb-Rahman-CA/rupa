import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';

import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { LucideAngularModule } from 'lucide-angular';

import { PageHeaderComponent } from '../../shared/components/page-header.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { openConfirm } from '../../shared/components/confirm-dialog.component';
import { AiChatMessageComponent } from './components/ai-chat-message.component';
import { AiActionCardComponent } from './components/ai-action-card.component';
import {
  AiQuickActionsComponent,
  AiQuickActionType,
} from './components/ai-quick-actions.component';
import { AiConsentService } from '../../core/services/ai-consent.service';
import { ThemeService } from '../../core/services/theme.service';
import {
  AiConversation,
  AiFinancialAssistantService,
} from '../../core/services/ai-financial-assistant.service';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { AudioCaptureService } from '../../core/services/audio-capture.service';
import { SpeechToTextService } from '../../core/services/speech-to-text.service';
import { ApplicationFeaturesService } from '../../core/services/application-features.service';
import { errText } from '../../shared/utils/error-utils';

/** A quick-action answer flattened for rendering. */
interface QuickResult {
  action: AiQuickActionType;
  summary: string;
  groups: Array<{ label: string; items: string[] }>;
}

const QUICK_META: Record<AiQuickActionType, { title: string; icon: string }> = {
  health: { title: 'Financial Health', icon: 'gauge' },
  insights: { title: 'Spending Insights', icon: 'trending-up' },
  savings: { title: 'Savings Recommendations', icon: 'piggy-bank' },
};

/**
 * AI Financial Assistant: a consent-gated chat over the user's own
 * aggregated data plus the three one-shot quick actions.
 *
 * Everything stateful lives in `AiFinancialAssistantService`; this page only
 * handles layout, the composer and rendering.
 */
@Component({
  selector: 'app-ai-assistant-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    LucideAngularModule,
    PageHeaderComponent,
    EmptyStateComponent,
    AiChatMessageComponent,
    AiActionCardComponent,
    AiQuickActionsComponent,
  ],
  template: `
    <app-page-header title="Rūpa Intelligence" subtitle="Smarter financial decisions with BiletAI.">
      <button
        class="icon-btn toggle-list"
        type="button"
        (click)="toggleList()"
        aria-label="Show conversations"
        title="Conversations"
      >
        <lucide-icon name="inbox" />
      </button>
      <button
        class="icon-btn"
        type="button"
        (click)="newConversation()"
        aria-label="New conversation"
        title="New conversation"
      >
        <lucide-icon name="plus" />
      </button>
    </app-page-header>

    @if (!configured()) {
      <app-empty-state
        [image]="theme.biletLogo()"
        title="The assistant needs a little setup"
        [message]="
          hasKey()
            ? 'Your app has an AI provider key, but you still need to allow rūpa to send questions to it.'
            : 'Add an AI provider key in Settings to chat about your finances. Nothing is sent until you allow it.'
        "
      />

      <div class="cta-row">
        @if (hasKey() && !consentGranted()) {
          <button mat-flat-button color="primary" type="button" (click)="allowAi()">
            Allow AI access
          </button>
        } @else {
          <button mat-flat-button color="primary" type="button" (click)="openSettings()">
            Open Settings
          </button>
        }
      </div>
    } @else {
      @if (showList()) {
        <div class="backdrop" (click)="toggleList()"></div>
      }

      <div class="layout" [class.list-open]="showList()">
        <aside class="sidebar" aria-label="Conversations">
          <div class="sidebar-head">
            <span>Conversations</span>
            <button
              class="icon-btn close-list"
              type="button"
              (click)="toggleList()"
              aria-label="Close conversations"
            >
              <lucide-icon name="x" />
            </button>
          </div>

          @if (conversations().length === 0) {
            <p class="empty-list">No conversations yet. Start one below.</p>
          } @else {
            <ul class="conv-list">
              @for (c of conversations(); track c.id) {
                <li class="conv-row" [class.active]="c.id === activeId()">
                  <button
                    class="conv"
                    type="button"
                    (click)="selectConversation(c.id)"
                    [attr.aria-current]="c.id === activeId() ? 'true' : null"
                  >
                    <span class="conv-title">{{ c.title }}</span>
                  </button>
                  <button
                    class="conv-delete"
                    type="button"
                    (click)="removeConversation(c)"
                    [attr.aria-label]="'Delete ' + c.title"
                    title="Delete conversation"
                  >
                    <lucide-icon name="trash-2" />
                  </button>
                </li>
              }
            </ul>
          }
        </aside>

        <section class="chat">
          @if (svc.error() && messages().length === 0) {
            <div class="error-banner" role="alert">
              <lucide-icon name="alert-circle" />
              <span>{{ svc.error() }}</span>
              <button
                class="dismiss"
                type="button"
                (click)="svc.clearError()"
                aria-label="Dismiss error"
              >
                <lucide-icon name="x" />
              </button>
            </div>
          }

          <div class="body" #scroller>
            @if (messages().length === 0) {
              <div class="intro">
                <div class="intro-icon" aria-hidden="true">
                  <img [src]="theme.biletLogo()" alt="" />
                </div>
                <h2>Ask about your money</h2>
                <p>
                  Questions are answered from an aggregated snapshot of your transactions, budgets,
                  subscriptions and debts.
                </p>
              </div>

              <app-ai-quick-actions
                [disabled]="svc.isLoading()"
                (actionSelected)="onQuickAction($event)"
              />
            } @else {
              <div class="messages">
                @for (m of messages(); track m.id) {
                  <app-ai-chat-message [message]="m" />
                  @if (m.action; as action) {
                    <app-ai-action-card
                      [action]="action"
                      (confirm)="confirmAction(action.id)"
                      (cancel)="cancelAction(action.id)"
                    />
                  }
                }
                @if (svc.isLoading()) {
                  @if (svc.streamingContent(); as streamText) {
                    <app-ai-chat-message
                      [message]="{ role: 'assistant', content: streamText, createdAt: '' }"
                      [isStreaming]="true"
                    />
                  } @else {
                    <div class="typing" role="status" aria-live="polite">
                      <span class="dot"></span>
                      <span class="dot"></span>
                      <span class="dot"></span>
                    </div>
                  }
                } @else if (svc.error(); as chatError) {
                  <app-ai-chat-message
                    [message]="{ role: 'assistant', content: chatError, createdAt: '' }"
                    [isError]="true"
                    (dismiss)="svc.clearError()"
                  />
                }
              </div>
            }

            @if (result(); as r) {
              <div class="result app-card">
                <header class="result-head">
                  <span class="result-icon" aria-hidden="true">
                    <lucide-icon [name]="meta(r).icon" />
                  </span>
                  <strong>{{ meta(r).title }}</strong>
                  <button
                    class="dismiss"
                    type="button"
                    (click)="result.set(null)"
                    aria-label="Close result"
                  >
                    <lucide-icon name="x" />
                  </button>
                </header>

                <p class="summary">{{ r.summary }}</p>

                @for (group of r.groups; track group.label) {
                  <div class="group">
                    <h3>{{ group.label }}</h3>
                    <ul>
                      @for (item of group.items; track $index) {
                        <li>
                          <lucide-icon name="check" />
                          <span>{{ item }}</span>
                        </li>
                      }
                    </ul>
                  </div>
                }
              </div>
            }
          </div>

          <div class="composer">
            <textarea
              rows="1"
              class="input"
              [value]="draft()"
              (input)="onComposerInput($event)"
              (keydown)="onComposerKeydown($event)"
              [disabled]="svc.isLoading() || isListening() || !!svc.pendingActionId()"
              placeholder="Ask about your spending…"
              aria-label="Message the financial assistant"
            ></textarea>
            @if (billScanningEnabled()) {
              <button
                class="attach"
                type="button"
                (click)="billInput.click()"
                [disabled]="svc.isLoading() || isListening() || !!svc.pendingActionId()"
                aria-label="Upload a bill image"
                title="Scan a bill"
              >
                <lucide-icon name="camera" />
              </button>
            }
            <input
              #billInput
              type="file"
              accept="image/*,image/heic,image/heif"
              style="display: none"
              (change)="onBillSelected($event)"
            />
            @if (voiceInputEnabled()) {
              <button
                class="mic"
                [class.listening]="isListening()"
                (click)="toggleVoiceRecording()"
                [disabled]="
                  svc.isLoading() || isListening() || !voiceConfigured() || !!svc.pendingActionId()
                "
                [attr.aria-label]="isListening() ? 'Stop voice input' : 'Start voice input'"
                [attr.title]="isListening() ? 'Stop listening' : 'Start voice input'"
              >
                <lucide-icon [name]="isListening() ? 'mic-off' : 'mic'" />
              </button>
            }
            <button
              class="send"
              type="button"
              (click)="send()"
              [disabled]="
                svc.isLoading() || isListening() || !draft().trim() || !!svc.pendingActionId()
              "
              aria-label="Send message"
              title="Send"
            >
              @if (svc.isLoading()) {
                <span class="spinner" aria-hidden="true"></span>
              } @else {
                <lucide-icon name="send" />
              }
            </button>
          </div>
        </section>
      </div>
    }
  `,
  styles: [
    `
      /* Fill the shell's main area (mobile-main / desktop content) so the
         page itself never scrolls — only the chat body does. The percentage
         resolves against the mobile shell's fixed main region; on desktop
         it falls back to auto and .chat's max-height keeps the page bounded. */
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
      }
      app-page-header,
      .cta-row {
        flex: 0 0 auto;
      }

      .icon-btn {
        width: 44px;
        height: 44px;
        border-radius: 14px;
        display: grid;
        place-items: center;
        background: var(--app-input-bg);
        border: 1px solid transparent;
        color: var(--app-ink);
        cursor: pointer;
        transition:
          background 0.15s ease,
          border-color 0.15s ease;
      }
      .icon-btn:hover {
        background: var(--app-surface);
        border-color: var(--app-hairline);
      }
      .icon-btn lucide-icon {
        width: 20px;
        height: 20px;
      }

      .cta-row {
        display: flex;
        justify-content: center;
        gap: 10px;
        margin-top: 14px;
      }

      /* ---------------------------------------------------------- layout */
      .layout {
        display: grid;
        grid-template-columns: 1fr;
        gap: 14px;
        flex: 1 1 auto;
        min-height: 0; /* let the flex column shrink instead of overflowing */
      }

      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.45);
        z-index: 29;
      }

      .sidebar {
        position: fixed;
        top: 0;
        bottom: 0;
        left: 0;
        width: min(80vw, 300px);
        z-index: 30;
        display: none;
        flex-direction: column;
        gap: 10px;
        padding: 16px;
        background: var(--app-surface);
        border-right: 1px solid var(--app-hairline);
        overflow-y: auto;
      }
      .layout.list-open .sidebar {
        display: flex;
      }

      .sidebar-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 13px;
        font-weight: 700;
        color: var(--app-ink);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      .empty-list {
        margin: 0;
        font-size: 13px;
        color: var(--app-ink-muted);
      }

      .conv-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .conv-row {
        display: flex;
        align-items: center;
        gap: 4px;
        border-radius: var(--app-radius-sm);
        border: 1px solid transparent;
      }
      .conv-row.active {
        background: var(--app-accent-soft);
        border-color: var(--app-hairline);
      }
      .conv {
        flex: 1;
        min-width: 0;
        text-align: left;
        padding: 10px 8px 10px 12px;
        background: none;
        border: none;
        cursor: pointer;
        font: inherit;
        color: var(--app-ink);
      }
      .conv-title {
        display: block;
        font-size: 13px;
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .conv-delete {
        width: 32px;
        height: 32px;
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        border: none;
        border-radius: 999px;
        background: none;
        color: var(--app-ink-muted);
        cursor: pointer;
      }
      .conv-delete:hover {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .conv-delete lucide-icon {
        width: 15px;
        height: 15px;
      }
      .close-list {
        display: grid;
      }

      /* ----------------------------------------------------------- chat */
      .chat {
        display: flex;
        flex-direction: column;
        min-height: 0; /* scroll inside .body, never grow the page */
        max-height: calc(100vh - 210px); /* fallback bound for auto-height hosts */
        max-height: calc(100dvh - 210px); /* tracks the mobile URL bar */
        background: var(--app-canvas);
        margin-bottom: 16px;
      }

      /* The mobile shell gives the host a definite height, so the chat can
         take every remaining pixel — no clamp needed, no page scroll. */
      @media (max-width: 767px) {
        .chat {
          max-height: none;
        }
      }

      .body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .intro {
        text-align: center;
        padding: 18px 8px 4px;
      }
      .intro-icon {
        margin: 0 auto 10px;
        display: grid;
        place-items: center;
      }
      .intro-icon lucide-icon {
        width: 24px;
        height: 24px;
      }
      .intro-icon img {
        width: 64px;
        height: 64px;
        object-fit: contain;
        border-radius: 8px;
      }
      .intro h2 {
        margin: 0 0 6px;
        font-size: 17px;
        color: var(--app-ink);
      }
      .intro p {
        margin: 0 auto;
        max-width: 420px;
        font-size: 13px;
        color: var(--app-ink-muted);
      }

      .messages {
        display: flex;
        flex-direction: column;
        padding-top: 4px;
      }

      .typing {
        display: flex;
        gap: 5px;
        align-items: center;
        padding: 10px 14px;
        width: fit-content;
        border-radius: var(--app-radius-md);
        background: var(--app-surface);
        border: 1px solid var(--app-hairline);
      }
      .typing .dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: var(--app-ink-subtle);
        animation: pulse 1.2s infinite ease-in-out;
      }
      .typing .dot:nth-child(2) {
        animation-delay: 0.15s;
      }
      .typing .dot:nth-child(3) {
        animation-delay: 0.3s;
      }
      @keyframes pulse {
        0%,
        60%,
        100% {
          opacity: 0.3;
          transform: translateY(0);
        }
        30% {
          opacity: 1;
          transform: translateY(-3px);
        }
      }

      .error-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 12px;
        padding: 10px 12px;
        border-radius: var(--app-radius-sm);
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font-size: 13px;
      }
      .error-banner > lucide-icon {
        width: 18px;
        height: 18px;
        flex: 0 0 auto;
      }
      .error-banner span {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .dismiss {
        width: 28px;
        height: 28px;
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        border: none;
        border-radius: 999px;
        background: none;
        color: inherit;
        cursor: pointer;
        opacity: 0.7;
      }
      .dismiss:hover {
        opacity: 1;
      }
      .dismiss lucide-icon {
        width: 15px;
        height: 15px;
      }

      .result {
        padding: 14px;
        margin-top: 2px;
      }
      .result-head {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--app-ink);
        font-size: 14px;
      }
      .result-head .dismiss {
        margin-left: auto;
        color: var(--app-ink-muted);
      }
      .result-icon {
        width: 30px;
        height: 30px;
        border-radius: 10px;
        display: grid;
        place-items: center;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .result-icon lucide-icon {
        width: 16px;
        height: 16px;
      }
      .summary {
        margin: 10px 0 0;
        font-size: 14px;
        line-height: 1.5;
        color: var(--app-ink);
      }
      .group {
        margin-top: 12px;
      }
      .group h3 {
        margin: 0 0 6px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--app-ink-subtle);
      }
      .group ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .group li {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        font-size: 13px;
        line-height: 1.45;
        color: var(--app-ink-muted);
      }
      .group li lucide-icon {
        width: 15px;
        height: 15px;
        margin-top: 2px;
        flex: 0 0 auto;
        color: var(--app-positive);
      }

      /* ------------------------------------------------------- composer */
      .composer {
        display: flex;
        align-items: flex-end;
        gap: 8px;
        margin-top: 12px;
        padding: 8px;
        border-radius: var(--app-radius-md);
        background: var(--app-surface);
        border: 1px solid var(--app-hairline);
        box-shadow: var(--app-shadow-sm);
      }
      .input {
        flex: 1;
        min-width: 0;
        resize: none;
        border: none;
        outline: none;
        background: transparent;
        color: var(--app-ink);
        font: inherit;
        font-size: 14px;
        line-height: 1.5;
        padding: 8px;
        max-height: 140px;
      }
      .input::placeholder {
        color: var(--app-ink-subtle);
      }
      .send {
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        border: none;
        border-radius: 999px;
        background: var(--app-accent);
        color: var(--app-ink-inverse);
        cursor: pointer;
        transition: opacity 0.15s ease;
      }
      .send:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .send lucide-icon {
        width: 18px;
        height: 18px;
      }
      .mic,
      .attach {
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        border: none;
        border-radius: 999px;
        background: var(--app-surface);
        color: var(--app-ink);
        cursor: pointer;
        transition:
          background 0.15s ease,
          color 0.15s ease;
      }
      .mic:disabled,
      .attach:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .mic.listening {
        background: var(--app-negative);
        color: var(--app-ink-inverse);
        animation: mic-pulse 1.2s ease-in-out infinite;
      }
      .mic lucide-icon,
      .attach lucide-icon {
        width: 18px;
        height: 18px;
      }
      @keyframes mic-pulse {
        0%,
        100% {
          opacity: 1;
          transform: scale(1);
        }
        50% {
          opacity: 0.65;
          transform: scale(1.05);
        }
      }
      .spinner {
        width: 16px;
        height: 16px;
        border: 2px solid currentColor;
        border-top-color: transparent;
        border-radius: 999px;
        animation: spin 0.7s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }

      .hint {
        margin: 8px 0 0;
        text-align: center;
        font-size: 11px;
        color: var(--app-ink-subtle);
      }

      /* ------------------------------------------------------ responsive */
      @media (min-width: 900px) {
        .layout {
          grid-template-columns: 250px 1fr;
        }
        .sidebar {
          position: static;
          width: auto;
          display: flex;
          min-height: 60vh;
          padding: 14px;
          border-radius: var(--app-radius-lg);
          background: var(--app-canvas);
          border: 1px solid var(--app-hairline);
        }
        .toggle-list,
        .close-list,
        .backdrop {
          display: none;
        }
      }
    `,
  ],
})
export class AiAssistantPage {
  readonly svc = inject(AiFinancialAssistantService);
  readonly theme = inject(ThemeService);
  private readonly settings = inject(AppSettingsService);
  private readonly consent = inject(AiConsentService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly audioCapture = inject(AudioCaptureService);
  private readonly speechToText = inject(SpeechToTextService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly draft = signal('');
  readonly showList = signal(false);
  readonly result = signal<QuickResult | null>(null);

  readonly conversations = this.svc.conversations;
  readonly messages = this.svc.messages;
  readonly activeId = this.svc.activeConversationId;
  readonly configured = this.svc.configured;

  readonly hasKey = computed(
    () => !!(this.settings.aiApiKey().trim() || (this.settings.geminiApiKey?.() ?? '').trim()),
  );
  readonly consentGranted = this.consent.granted;

  readonly voiceConfigured = computed(() => !!this.settings.sttApiKey().trim());
  readonly isListening = signal(false);

  readonly aiAssistantEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('AI_ASSISTANT'),
  );
  readonly voiceInputEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('VOICE_INPUT'),
  );
  readonly billScanningEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('BILL_SCANNING'),
  );

  private readonly scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');

  constructor() {
    // Keep the newest message (streaming reply or inline error bubble) in view.
    effect(() => {
      const length = this.svc.messages().length;
      const busy = this.svc.isLoading();
      const streaming = this.svc.streamingContent();
      const err = this.svc.error();
      const element = this.scroller()?.nativeElement;
      if (!element) return;
      void length;
      void busy;
      void streaming;
      void err;
      queueMicrotask(() => {
        element.scrollTop = element.scrollHeight;
      });
    });

    effect(() => {
      // Features load lazily; the shell already requires authentication before
      // rendering this page, so no auth check is needed here.
      void this.applicationFeatures.loadFeatures();
    });

    void this.svc.listConversations();
  }

  toggleList(): void {
    this.showList.update((open) => !open);
  }

  newConversation(): void {
    this.svc.startNewConversation();
    this.result.set(null);
    this.showList.set(false);
  }

  async selectConversation(id: string): Promise<void> {
    this.showList.set(false);
    this.result.set(null);
    await this.svc.loadConversation(id);
  }

  async removeConversation(conversation: AiConversation): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: `Delete "${conversation.title}"?`,
      message: 'The conversation and all of its messages are removed permanently.',
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (!ok) return;

    try {
      await this.svc.deleteConversation(conversation.id);
    } catch (e: unknown) {
      this.snack.open(errText(e, 'Could not delete that conversation.'), 'Dismiss', {
        duration: 4000,
      });
    }
  }

  onComposerInput(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
  }

  onComposerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void this.send();
    }
  }

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.svc.isLoading() || this.svc.pendingActionId()) return;
    this.draft.set('');
    this.result.set(null);
    try {
      await this.svc.sendMessage(text);
    } catch {
      // The service already published a human-readable error banner.
    }
  }

  /**
   * Scans an attached bill image: the service asks for AI consent, reads
   * the receipt and proposes the transaction as a normal confirmation card.
   * The input resets immediately so re-attaching the same photo works.
   */
  async onBillSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (!file) return;
    this.result.set(null);
    try {
      await this.svc.scanBill(file);
    } catch {
      // The service already published a human-readable error banner.
    }
  }

  /** Runs the change shown on a confirmation card (tap-only, never voice). */
  async confirmAction(actionId: string): Promise<void> {
    if (this.svc.isLoading()) return;
    try {
      await this.svc.confirmAction(actionId);
    } catch {
      // The service already published a human-readable error banner.
    }
  }

  /** Dismisses a confirmation card — nothing is written. */
  async cancelAction(actionId: string): Promise<void> {
    if (this.svc.isLoading()) return;
    try {
      await this.svc.cancelAction(actionId);
    } catch {
      // Cancelling never fails the chat; ignore quietly.
    }
  }

  toggleVoiceRecording(): void {
    if (this.isListening()) {
      void this.stopVoiceRecording();
    } else {
      this.startVoiceRecording();
    }
  }

  private startVoiceRecording(): void {
    if (this.isListening() || this.svc.isLoading()) return;

    if (!this.voiceConfigured()) {
      this.snack.open(
        'Voice input is not configured on this device. You can still type your message.',
        'Dismiss',
        { duration: 4000 },
      );
      return;
    }

    this.isListening.set(true);

    try {
      void this.audioCapture.startRecording();
    } catch (err) {
      this.isListening.set(false);
      const message = err instanceof Error ? err.message : 'Microphone access was denied.';
      this.snack.open(message, 'Dismiss', { duration: 4000 });
      console.error('Audio capture start failed', err);
    }
  }

  private async stopVoiceRecording(): Promise<void> {
    this.isListening.set(false);

    let blob: Blob | null = null;
    try {
      const result = await this.audioCapture.stopRecording();
      blob = result.blob;
    } catch (err) {
      console.error('Audio capture stop failed', err);
      this.snack.open('Could not finish recording. Try typing your message instead.', 'Dismiss', {
        duration: 4000,
      });
      return;
    }

    if (!blob || blob.size === 0) {
      this.snack.open('No audio recorded. Try again or type your message.', 'Dismiss', {
        duration: 4000,
      });
      return;
    }

    try {
      const transcript = await this.speechToText.transcribe(blob, {
        languageCode: 'en',
      });
      const text = (transcript ?? '').trim();
      this.draft.set(text);
      if (text) {
        void this.send();
      }
    } catch (err) {
      console.error('Speech-to-text failed', err);
      this.snack.open('Voice transcription failed. Try typing your message instead.', 'Dismiss', {
        duration: 4000,
      });
    }
  }

  async onQuickAction(action: AiQuickActionType): Promise<void> {
    if (this.svc.isLoading()) return;
    this.result.set(null);
    this.svc.clearError();

    try {
      if (action === 'health') {
        const r = await this.svc.financialHealth();
        this.result.set({
          action,
          summary: r.summary,
          groups: [
            { label: 'Strengths', items: r.strengths },
            { label: 'Concerns', items: r.concerns },
            { label: 'Suggestions', items: r.suggestions },
          ].filter((g) => g.items.length > 0),
        });
      } else if (action === 'insights') {
        const r = await this.svc.spendingInsights();
        this.result.set({
          action,
          summary: r.summary,
          groups: [{ label: 'Insights', items: r.insights }].filter((g) => g.items.length > 0),
        });
      } else {
        const r = await this.svc.savingsRecommendations();
        this.result.set({
          action,
          summary: r.summary,
          groups: [{ label: 'Recommendations', items: r.recommendations }].filter(
            (g) => g.items.length > 0,
          ),
        });
      }
    } catch {
      // Error banner is published by the service.
    }
  }

  meta(result: QuickResult): { title: string; icon: string } {
    return QUICK_META[result.action];
  }

  allowAi(): void {
    void this.svc.requestConsent();
  }

  openSettings(): void {
    void this.router.navigate(['/settings']);
  }
}
