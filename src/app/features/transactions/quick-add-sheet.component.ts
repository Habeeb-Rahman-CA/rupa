import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheet,
  MatBottomSheetRef,
} from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatChipsModule } from '@angular/material/chips';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';

import { LucideAngularModule } from 'lucide-angular';

import { CategoriesService } from '../../core/services/categories.service';
import { TransactionsService } from '../../core/services/transactions.service';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { BillScannerService, ExtractionResult } from '../../core/services/bill-scanner.service';
import { AiConsentService } from '../../core/services/ai-consent.service';
import { ThemeService } from '../../core/services/theme.service';
import { openAiConsent } from '../../shared/components/ai-consent-dialog.component';
import { AudioCaptureService } from '../../core/services/audio-capture.service';
import { SpeechToTextService } from '../../core/services/speech-to-text.service';
import { VoiceExpenseParserService } from '../../core/services/voice-expense-parser.service';
import { VoicePreviewComponent, VoicePreviewData } from './voice-preview.component';
import { VoiceEntry } from '../../core/services/voice-expense-parser.service';
import {
  Category,
  CategoryKind,
  PaymentMode,
  Transaction,
  TxDirection,
  TxSource,
  isSavingsCategory,
} from '../../core/models/domain.models';
import {
  getCategoryIcon,
  isWalletSpendingCategory,
  MAX_CATEGORY_NAME_LENGTH,
} from '../../shared/utils/category-utils';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { SelectFieldComponent, SelectOption } from '../../shared/components/select-field.component';
import { SignedMoneyPipe } from '../../shared/pipes/signed-money.pipe';
import { SheetDragCloseDirective } from '../../shared/directives/sheet-drag-close.directive';
import { SetOpeningBalanceSheetComponent } from '../dashboard/set-opening-balance-sheet.component';
import { errorText } from '../../shared/utils/error-utils';
import { environment } from '../../../environments/environment';

const NEW_CATEGORY = '__new__';

/**
 * Sources a quick-add chip may repeat. Linked entries (transfers, wallet
 * moves, subscriptions, debts, opening balance) are managed from their own
 * screens, so re-adding one here would be wrong.
 */
const QUICK_CHIP_SOURCES: ReadonlySet<TxSource> = new Set(['manual', 'voice']);

/** How many chips the Quick add row shows at most. */
const QUICK_CHIP_LIMIT = 2;

/** One recent entry the Quick add row offers to repeat. */
interface QuickChip {
  /** Transaction id — stable `@for` track key. */
  id: string;
  amount: number;
  direction: TxDirection;
  categoryId: string;
  label: string;
  icon: string;
}

/**
 * Lifecycle of the AI voice input bar. Errors are carried separately in
 * `voiceError` so they can be shown alongside either `idle` or
 * `transcription` (a failed parse keeps the transcript on screen).
 */
type VoicePhase = 'idle' | 'listening' | 'processing' | 'transcription';

export interface QuickAddSheetData {
  defaultKind?: CategoryKind;
}

/**
 * Client-generated idempotency key for a save attempt (same fallback chain
 * as the wallet and money-held services).
 */
function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`
    .padEnd(32, '0')
    .slice(0, 32);
  return `${hex.slice(0, 8)}-4${hex.slice(9, 12)}-8${hex.slice(13, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

@Component({
  selector: 'app-quick-add-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SheetDragCloseDirective,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatChipsModule,
    MatProgressSpinnerModule,
    LucideAngularModule,
    TextFieldComponent,
    SelectFieldComponent,
    SignedMoneyPipe,
  ],
  template: `
    <div class="sheet">
      <div appSheetDragClose></div>
      <header class="sheet-header">
        <h2>
          @switch (txKind()) {
            @case ('expense') {
              Expense
            }
            @case ('income') {
              Income
            }
            @case ('savings') {
              Savings
            }
          }
        </h2>
        <mat-button-toggle-group
          [value]="txKind()"
          (change)="setTxKind($event.value)"
          hideSingleSelectionIndicator
          class="direction-toggle"
        >
          <mat-button-toggle value="expense">Expense</mat-button-toggle>
          <mat-button-toggle value="income">Income</mat-button-toggle>
          <mat-button-toggle value="savings">Savings</mat-button-toggle>
        </mat-button-toggle-group>
      </header>

      <!-- Quick add — one tap re-fills the sheet from a recent entry. The
           chips follow the Expense/Income/Savings toggle above, so they can
           never disagree with the kind of transaction being recorded. -->
      @if (quickChips().length > 0) {
        <div class="quick-chips-block">
          <div class="quick-chip-row">
            @for (chip of quickChips(); track chip.id) {
              <button
                type="button"
                class="quick-chip"
                [class.is-active]="isChipActive(chip)"
                [attr.aria-pressed]="isChipActive(chip)"
                [title]="'Fill in ' + chip.label + ' from your latest entries'"
                (click)="applyQuickChip(chip)"
              >
                <lucide-icon [name]="chip.icon" class="quick-chip-icon" />
                <span class="quick-chip-amount">{{
                  chip.amount | signedMoney: chip.direction
                }}</span>
                <span class="quick-chip-label">{{ chip.label }}</span>
              </button>
            }
          </div>
        </div>
      }

      <input
        #galleryInput
        type="file"
        accept="image/*,image/heic,image/heif"
        style="display: none"
        (change)="onFileSelected($event)"
      />

      <!-- One AI control for every capture path: voice input is the primary
           action and keeps the full assistant button (brand glyph, halo,
           waveform, inverted black fill while listening); uploading a bill
           rides along beside it. Detail that needs room — progress,
           transcript, errors — unfolds below. -->
      <div
        class="ai-bar"
        [attr.data-state]="voicePhase()"
        [class.is-scanning]="scanningBill()"
        [class.has-error]="voiceError() !== null"
      >
        <div class="ai-bar-row" [class.is-voice-active]="voicePhase() !== 'idle'">
          @if (sttBeta) {
            <button
              type="button"
              class="voice-btn"
              [class.is-listening]="recordingVoice()"
              [disabled]="
                submitting() ||
                scanningBill() ||
                processingVoice() ||
                voicePhase() === 'transcription'
              "
              (click)="onVoiceRecord()"
              [title]="
                processingVoice()
                  ? 'Processing recording'
                  : recordingVoice()
                    ? 'Stop recording'
                    : 'Tap to speak'
              "
            >
              <span class="voice-ai-mark" aria-hidden="true">
                <span class="voice-ai-clip">
                  <img class="voice-ai-logo" [src]="theme.biletLogo()" alt="" />
                  @if (processingVoice() || scanningBill()) {
                    <span class="voice-ai-sheen"></span>
                  }
                </span>
              </span>
              <span class="voice-label">{{ aiLabel() }}</span>
              @if (recordingVoice()) {
                <span class="voice-wave" aria-hidden="true">
                  @for (bar of waveBars; track bar) {
                    <i [style.animation-delay.ms]="bar * 85"></i>
                  }
                </span>
              }
            </button>
          }

          <!-- Collapses out of the row while a voice entry is in flight, so
               the voice button can take the full width; it animates back in
               as soon as the entry is cancelled or saved. -->
          <div class="upload-wrap">
            <button
              type="button"
              class="upload-btn"
              (click)="galleryInput.click()"
              [disabled]="scanningBill()"
              title="Upload a bill image"
              aria-label="Upload bill"
            >
              <lucide-icon name="camera" class="upload-btn-icon" />
              <span>Scan bill</span>
            </button>
          </div>
        </div>

        @if (scanningBill()) {
          <div class="scan-progress">
            <div class="scan-progress-track">
              <div class="scan-progress-fill" [style.width.%]="scanProgress()"></div>
            </div>
            <span class="scan-progress-label">{{ scanProgress() }}%</span>
          </div>
        }

        @if (
          sttBeta &&
          (recordingVoice() ||
            processingVoice() ||
            voicePhase() === 'transcription' ||
            voiceError())
        ) {
          <div class="voice-status" aria-live="polite">
            @if (recordingVoice()) {
              <span class="voice-hint">Speak your entries, then tap to stop</span>
            }

            @if (processingVoice()) {
              <span class="voice-processing" role="status" aria-live="polite">
                <mat-spinner diameter="16" class="voice-spinner" />
                <span class="voice-processing-text">{{ voiceStatus() }}</span>
              </span>
            }

            @if (voicePhase() === 'transcription') {
              <div class="voice-result" role="group" aria-label="Confirm voice transcription">
                <span class="voice-transcript" [attr.title]="voiceRawText()" aria-live="polite">
                  <lucide-icon name="sparkles" class="voice-ai-glyph" aria-hidden="true" />
                  <span class="voice-transcript-text">{{ voiceRawText() }}</span>
                </span>
                <button
                  type="button"
                  class="voice-confirm"
                  (click)="confirmVoiceTranscript()"
                  title="Continue with AI"
                  aria-label="Confirm and continue with AI"
                >
                  <lucide-icon name="check" class="voice-action-icon" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="voice-cancel"
                  (click)="cancelVoice()"
                  title="Discard transcript"
                  aria-label="Cancel voice entry"
                >
                  <lucide-icon name="x" class="voice-action-icon" aria-hidden="true" />
                </button>
              </div>
            }

            @if (voiceError()) {
              <span class="voice-error" role="alert">
                <lucide-icon name="alert-circle" class="voice-error-icon" aria-hidden="true" />
                <span>{{ voiceError() }}</span>
              </span>
            }
          </div>
        }
      </div>

      <app-text-field
        label="Amount"
        placeholder="0.00"
        type="number"
        inputmode="decimal"
        [min]="0"
        [step]="0.01"
        autocomplete="off"
        [value]="amount()"
        (valueChange)="amount.set(toNum($event))"
        (enter)="save()"
        [autofocus]="true"
        [invalid]="!!amountError()"
        [error]="amountError()"
      >
        <span prefix>₹</span>
      </app-text-field>

      <!-- Payment mode and the bank choice share one row: the left segment
           is the Cash/Bank toggle — tap it to flip the mode in place — and
           the right half carries the choice itself: the bank picker when
           Bank is active, a plain placeholder for Cash (which needs no
           selection), or the add-account shortcut when none exist yet. -->
      <div class="field-group">
        <div class="ft-label">Payment Mode</div>
        <div class="pay-row" role="group" aria-label="Payment mode">
          <button
            type="button"
            class="pay-mode"
            (click)="togglePaymentMode()"
            [attr.aria-label]="modeToggleAria()"
          >
            <lucide-icon
              class="pay-mode-icon"
              [name]="paymentMode() === 'bank' ? 'landmark' : 'wallet'"
              aria-hidden="true"
            />
            <span>{{ paymentMode() === 'bank' ? 'Bank' : 'Cash' }}</span>
          </button>

          <div class="pay-detail">
            @if (paymentMode() === 'bank') {
              @if (bankAccountOptions().length > 0) {
                <app-select-field
                  class="pay-select"
                  placeholder="Choose account"
                  [options]="bankAccountOptions()"
                  [value]="selectedBankAccountId()"
                  (valueChange)="selectedBankAccountId.set($any($event))"
                />
              } @else {
                <button type="button" class="pay-empty" (click)="openBankAccounts()">
                  <span>No accounts yet</span>
                  <span class="pay-empty-cta">Add</span>
                </button>
              }
            } @else {
              <span class="pay-static">Paid as cash</span>
            }
          </div>
        </div>
      </div>

      <!-- Category list is one scrolling line: chips swipe sideways instead
           of wrapping into rows, so a long list costs exactly the same
           single row as a short one. The "+ New category" action lives on
           its own second line — outside the scroll — so it is never buried
           past a long list, and it swaps into an inline input in place
           instead of opening a separate field below. -->
      <div>
        <div class="micro-label cat-label">Category</div>
        @if (relevantCategories().length > 0) {
          <div class="cat-scroll" #catScroll>
            <mat-chip-listbox
              [ngModel]="selectedCategoryId()"
              (ngModelChange)="selectedCategoryId.set($event)"
              aria-label="Category"
            >
              @for (c of relevantCategories(); track c.id) {
                <mat-chip-option [value]="c.id">{{ c.name }}</mat-chip-option>
              }
            </mat-chip-listbox>
          </div>
        }
        <div class="cat-new-row">
          @if (selectedCategoryId() === NEW_CATEGORY) {
            <!-- The chip becomes this input, on the same line. Enter (or
                 the ✓) confirms: the category is created and selected
                 immediately, so Save then uses a real category id. -->
            <div class="new-cat-entry">
              <input
                #newCatInput
                class="new-cat-input"
                type="text"
                autocomplete="off"
                maxlength="40"
                [placeholder]="
                  'New ' + txKind() + ' category — e.g. ' + (txKind() === 'savings' ? 'Gold Reserve' : 'Petrol')
                "
                aria-label="New category name"
                [ngModel]="newCategoryName()"
                (ngModelChange)="newCategoryName.set($event)"
                (keydown.enter)="confirmNewCategory()"
                (keydown.escape)="cancelNewCategory()"
              />
              <button
                type="button"
                class="new-cat-confirm"
                aria-label="Create category"
                [disabled]="creatingCategory()"
                (click)="confirmNewCategory()"
              >
                {{ creatingCategory() ? '…' : '✓' }}
              </button>
            </div>
          } @else {
            <mat-chip-listbox
              [ngModel]="selectedCategoryId()"
              (ngModelChange)="selectedCategoryId.set($event)"
              aria-label="Add category"
            >
              <mat-chip-option [value]="NEW_CATEGORY"> + New category </mat-chip-option>
            </mat-chip-listbox>
          }
        </div>
        @if (relevantCategories().length === 0) {
          <p class="hint" style="margin-top: 6px; font-size: 12px; color: var(--app-ink-muted);">
            No categories, Select '+ New category' to create one.
          </p>
        }
      </div>

      <app-text-field
        label="Note (optional)"
        [placeholder]="
          txKind() === 'savings'
            ? 'e.g. Set aside from monthly salary'
            : 'A quick reminder for later'
        "
        autocomplete="off"
        [value]="notes()"
        (valueChange)="notes.set($event ? String($event) : '')"
        (enter)="save()"
      />

      <div class="actions">
        <button mat-button (click)="close()" [disabled]="submitting()">Cancel</button>
        <button
          mat-flat-button
          color="primary"
          (click)="save()"
          [disabled]="!canSave() || submitting()"
        >
          {{ submitting() ? 'Saving…' : txKind() === 'savings' ? 'Move to Savings' : 'Save' }}
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      .sheet {
        padding: 16px 20px 0px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .sheet-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h2 {
        margin: 0;
        font-size: 16px;
        font-weight: 600;
      }
      /* Label over the payment row — the same 13px field label the Amount
         and Note fields use — with a tight 6px gap so the pair reads as one
         control rather than two separate blocks. */
      .field-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
      }
      .ft-label {
        font-size: 13px;
        font-weight: 500;
        color: var(--app-ink);
      }
      /* Payment mode + bank choice render as one .pay-row — the styles live
         in styles.scss, shared with every other sheet that offers
         Cash / Bank, so the row is identical everywhere. */
      .cat-label {
        margin-bottom: 8px;
      }
      /* One scrolling line of chips instead of a wrapping wall. The row
         bleeds through the sheet's side padding so one more chip peeks in,
         and both edges fade so it reads as "more to the right" rather than
         as a clipped row. The fade sits inside the 20px padding, so the
         first chip is fully opaque at rest. */
      .cat-scroll {
        min-width: 0;
        margin: 0 -20px;
        padding: 0 20px;
        overflow-x: auto;
        overscroll-behavior-x: contain;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
        -webkit-mask-image: linear-gradient(
          to right,
          transparent 0,
          #000 16px,
          #000 calc(100% - 16px),
          transparent 100%
        );
        mask-image: linear-gradient(
          to right,
          transparent 0,
          #000 16px,
          #000 calc(100% - 16px),
          transparent 100%
        );
      }
      .cat-scroll::-webkit-scrollbar {
        display: none;
      }
      /* Material's chip set wraps by default — here the row scrolls, and
         chips keep their natural width instead of shrinking (a name longer
         than the row still ellipsises inside its own chip). The inner set
         div lives inside MatChipListbox, which renders with
         ViewEncapsulation.None, so it carries no scoping attribute of ours
         and the rule has to reach past it with ::ng-deep. */
      .cat-scroll mat-chip-listbox {
        display: block;
      }
      .cat-scroll mat-chip-listbox ::ng-deep .mdc-evolution-chip-set__chips {
        flex-flow: row nowrap;
        /* The set is block-level, so it would stay container-width and let
           the chips spill out of it; sizing it to its content hands the
           overflow to .cat-scroll, which is the element that actually
           scrolls. */
        width: max-content;
        padding-right: 20px !important;
      }
      .cat-scroll mat-chip-option {
        flex: 0 0 auto;
      }
      /* Second line under the scroll: the "+ New category" action always
         stays visible here — never buried at the end of the horizontal
         list — and swaps into an inline input in place, so naming the
         category doesn't push the rest of the form around. */
      .cat-new-row {
        margin-top: 8px;
      }
      .cat-new-row mat-chip-listbox {
        display: block;
      }
      .new-cat-entry {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .new-cat-input {
        flex: 1 1 auto;
        min-width: 0;
        height: 36px;
        padding: 0 14px;
        border: 1px solid var(--app-hairline);
        border-radius: 999px;
        background: var(--app-surface);
        color: var(--app-ink);
        font-family: inherit;
        font-size: 13px;
      }
      .new-cat-input:focus {
        outline: none;
        border-color: var(--app-accent);
      }
      .new-cat-input::placeholder {
        color: var(--app-ink-muted);
      }
      .new-cat-confirm {
        flex: 0 0 auto;
        width: 36px;
        height: 36px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: none;
        border-radius: 50%;
        background: var(--app-accent);
        color: var(--app-surface);
        font-size: 15px;
        line-height: 1;
        cursor: pointer;
      }
      .new-cat-confirm:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .new-cat-confirm:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .starting-balance-link {
        font-size: 12px;
        color: var(--app-ink-muted);
      }
      /* Actions stay reachable: the bottom-sheet container is what scrolls
         (max-height 80vh), so the row pins to its bottom while long forms
         pass underneath. The surface fill keeps the buttons legible over the
         scrolling content and the hairline marks the bar without needing a
         scroll listener; it can only travel down to the sheet's content box,
         so the container's safe-area padding stays clear. Full-bleed via the
         sheet's own 20px side padding. */
      .actions {
        position: sticky;
        bottom: 0;
        z-index: 1;
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin: 4px -20px 0;
        padding: 12px 20px 12px;
        background: var(--app-surface);
        border-top: 1px solid var(--app-hairline);
      }
      .direction-toggle {
        transform: scale(0.9);
        transform-origin: right center;
      }

      /* Quick add — recent-entry chips above the amount field. */
      .quick-chips-block {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .quick-chips-label {
        margin: 0;
      }
      .quick-chip-row {
        display: flex;
        flex-wrap: nowrap;
        gap: 8px;
        padding-bottom: 2px;
      }
      /* Chips share the row instead of scrolling it: with the row capped at
         two, both must be visible at once even on a narrow phone. Each chip
         keeps its natural width but is allowed to shrink (min-width: 0), and
         the label takes the ellipsis — the amount never gets clipped because
         its text is nowrap and has no min-width to give up. */
      .quick-chip {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        padding: 8px 13px;
        border: 1px solid var(--app-hairline);
        border-radius: 999px;
        background: var(--app-surface);
        color: var(--app-ink);
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: -0.1px;
        white-space: nowrap;
        cursor: pointer;
        transition:
          background 0.15s ease,
          border-color 0.15s ease,
          color 0.15s ease;
      }
      .quick-chip:hover {
        background: var(--app-accent-soft);
        border-color: var(--app-accent);
      }
      .quick-chip:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      /* Selected state mirrors the app's chosen-chip treatment: ink pill
         with the inverse label (flips correctly in dark mode too). */
      .quick-chip.is-active {
        background: var(--app-ink-dark);
        border-color: var(--app-ink-dark);
        color: var(--app-ink-inverse);
      }
      .quick-chip-icon {
        width: 14px;
        height: 14px;
        flex: 0 0 auto;
        color: var(--app-accent);
      }
      .quick-chip.is-active .quick-chip-icon {
        color: currentColor;
        opacity: 0.85;
      }
      .quick-chip-label {
        color: var(--app-ink-muted);
        font-weight: 500;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .quick-chip.is-active .quick-chip-label,
      .quick-chip.is-active .quick-chip-amount {
        color: inherit;
        opacity: 0.85;
      }
      /* Finger-sized targets on touch devices (the PWA case). */
      @media (pointer: coarse) {
        .quick-chip {
          padding: 8px 12px;
        }
      }
      /* ------------------------------------------------------------------
       * Single AI capture bar — one glass surface holding the primary voice
       * button (which owns the animations and the inverted fill while
       * listening) plus the Upload bill action beside it.
       * Detail that needs room — progress, transcript, errors — unfolds
       * below the row.
       * States are driven by [data-state] on .ai-bar:
       *   idle | listening | processing | transcription
       * ------------------------------------------------------------------ */
      .ai-bar {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px 10px;
        border: 1px solid var(--app-hairline);
        border-radius: 12px;
        background-color: var(--app-surface);
        -webkit-backdrop-filter: blur(10px);
        overflow: hidden;
        transition:
          border-color 0.25s ease,
          box-shadow 0.25s ease;
      }
      .ai-bar.is-scanning,
      .ai-bar[data-state='listening'],
      .ai-bar[data-state='processing'] {
        border-color: rgba(107, 114, 128, 0.45);
      }
      .ai-bar[data-state='listening'] {
        background-color: var(--app-accent-soft);
      }
      .ai-bar.has-error {
        border-color: rgba(239, 68, 68, 0.4);
      }
      /* One row, two children. Every bit of the swap's motion belongs to the
         upload wrapper — its margin-left and max-width move on the identical
         curve — the same cubic-bezier(0.22, 1, 0.36, 1) ease-out used
         everywhere else in the sheet — so the voice button's width (row
         minus that wrapper) follows exactly. One animation instead of two
         means there is nothing that can drift out of sync. */
      .ai-bar-row {
        display: flex;
        align-items: center;
        min-width: 0;
      }
      /* Voice input is the primary control — the original assistant button:
         an accent-soft pill that inverts to the solid accent fill (black in
         the light theme) while listening, with its halo, sheen and waveform
         animations intact. It takes every pixel of the row the Upload bill
         button doesn't need, so the label ellipsises instead of wrapping. */
      .voice-btn {
        position: relative;
        display: flex;
        align-items: center;
        gap: 9px;
        flex: 1 1 auto;
        min-width: 0;
        border: 1px solid var(--app-hairline);
        border-radius: 12px;
        background: var(--app-accent-soft);
        color: var(--app-ink);
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: -0.1px;
        cursor: pointer;
        transition:
          background-color 0.2s ease,
          color 0.2s ease,
          border-color 0.2s ease,
          box-shadow 0.25s ease,
          transform 0.15s ease;
      }
      .voice-btn:not([disabled]):hover {
        border-color: var(--app-ink);
        box-shadow:
          0 0 0 4px var(--app-accent-soft),
          0 8px 16px -12px rgba(15, 17, 20, 0.7);
      }
      .voice-btn:not([disabled]):active {
        transform: translateY(1px);
      }
      .voice-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .voice-btn[disabled] {
        cursor: default;
        opacity: 0.72;
      }
      .voice-label {
        flex: 0 1 auto;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      /* Listening: inverted pill + live waveform. */
      .voice-btn.is-listening {
        background-color: var(--app-accent);
        background-image: linear-gradient(
          180deg,
          rgba(255, 255, 255, 0.18),
          rgba(255, 255, 255, 0) 60%
        );
        border-color: transparent;
        color: var(--app-ink-inverse);
        box-shadow:
          0 12px 24px -18px rgba(15, 17, 20, 0.9),
          inset 0 1px 0 rgba(255, 255, 255, 0.3);
      }
      .voice-btn.is-listening:not([disabled]):hover {
        border-color: transparent;
        box-shadow:
          0 12px 24px -16px rgba(15, 17, 20, 0.9),
          inset 0 1px 0 rgba(255, 255, 255, 0.35);
      }

      /* The only animated thing in the swap: the wrapper's margin-left and
         max-width, both on the same duration and easing so they can never
         disagree — the voice button's width is simply "row minus wrapper",
         so it tracks them exactly and grows in one unbroken sweep.

         margin-left (not margin-right on the button) because it is the
         wrapper's own geometry: the button carries no width transition, so
         it follows the row for free instead of running a second, competing
         animation.

         The idle max-width (180px) sits just above the label's natural
         width, so the shrink starts moving the row on the very first frame
         instead of wasting the early, fast part of the ease-out on a
         wrapper that is already narrower than its cap.

         0.44s ease-out covers a long slide (a ~150px button) without a
         jerk at either end; visibility is delayed to match, so the button
         can't be clicked or tabbed into while it is invisible, and is
         reachable again the instant it reappears. */
      .upload-wrap {
        display: flex;
        flex: 0 0 auto;
        align-self: stretch;
        margin-left: 8px;
        max-width: 180px;
        overflow: hidden;
        opacity: 1;
        visibility: visible;
        transition:
          margin-left 0.44s cubic-bezier(0.22, 1, 0.36, 1),
          max-width 0.44s cubic-bezier(0.22, 1, 0.36, 1),
          opacity 0.22s ease,
          visibility 0s linear;
      }
      .ai-bar-row.is-voice-active .upload-wrap {
        margin-left: 0;
        max-width: 0;
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transition:
          margin-left 0.44s cubic-bezier(0.22, 1, 0.36, 1),
          max-width 0.44s cubic-bezier(0.22, 1, 0.36, 1),
          opacity 0.22s ease,
          visibility 0s linear 0.44s;
      }

      /* Upload bill rides beside the voice button in the same bar. It keeps
         a real text label — that is what the row reads as — and stretches to
         the voice button's height so the pair looks like one control. */
      .upload-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        flex: 0 0 auto;
        align-self: stretch;
        min-height: 36px;
        padding: 0 11px;
        background: transparent;
        border: 1px solid var(--app-hairline);
        border-radius: 10px;
        color: var(--app-ink-muted);
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: -0.1px;
        white-space: nowrap;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .upload-btn:hover:not([disabled]) {
        background: var(--app-accent-soft);
        color: var(--app-accent);
        border-color: var(--app-accent);
      }
      .upload-btn:active:not([disabled]) {
        transform: translateY(-1px);
      }
      .upload-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .upload-btn[disabled] {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .upload-btn-icon {
        width: 15px;
        height: 15px;
      }
      /* Narrow phones: trim the glyph, gaps and paddings so "Tap to speak"
         still fits on one line next to "Upload bill". */
      @media (max-width: 380px) {
        .voice-ai-mark {
          width: 30px;
          height: 30px;
          border-radius: 8px;
        }
        .voice-btn {
          gap: 7px;
          padding: 7px 10px;
          font-size: 12.5px;
        }
        .upload-btn {
          padding: 0 9px;
          font-size: 12px;
        }
      }
      .scan-progress {
        margin-top: 2px;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .scan-progress-track {
        flex: 1;
        height: 4px;
        background: var(--app-bg-hover);
        border-radius: 2px;
        overflow: hidden;
      }
      .scan-progress-fill {
        height: 100%;
        background: var(--app-accent);
        border-radius: 2px;
        transition: width 0.2s ease;
      }
      .scan-progress-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--app-ink-muted);
        min-width: 28px;
      }
      /* Transient detail lives under the row inside the same glass surface:
         the recording hint, the transcription spinner, the confirm/cancel
         transcript and any error pill. */
      .voice-status {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      /* Brand mark: gradient-ringed AI tile with a breathing halo — the same
         glyph heads both the scan and voice paths. */
      .voice-ai-mark {
        position: relative;
        display: inline-flex;
        width: 36px;
        height: 36px;
        flex: 0 0 auto;
        border-radius: 10px;
      }
      /* Clips the logo + sheen; kept separate so the halo isn't clipped. */
      .voice-ai-clip {
        position: relative;
        display: block;
        width: 100%;
        height: 100%;
        border-radius: 8.5px;
        overflow: hidden;
      }
      .voice-ai-mark::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: inherit;
        pointer-events: none;
        animation: voice-breathe 2.8s ease-in-out infinite;
      }
      /* The halo beats faster while the assistant is working — listening or
         scanning a bill. */
      .voice-btn.is-listening .voice-ai-mark::after,
      .ai-bar.is-scanning .voice-ai-mark::after {
        animation-duration: 1.5s;
      }
      /* Keeps the dark tile readable when the pill inverts to near-black. */
      .voice-btn.is-listening .voice-ai-mark {
        background: linear-gradient(145deg, #f3f4f6 0%, #9ca3af 60%, #6b7280 100%);
      }
      .voice-ai-logo {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      /* Shimmer sweeping across the mark while the AI is thinking. */
      .voice-ai-sheen {
        position: absolute;
        inset: 0;
        border-radius: inherit;
        background: linear-gradient(
          115deg,
          rgba(255, 255, 255, 0) 32%,
          rgba(255, 255, 255, 0.75) 50%,
          rgba(255, 255, 255, 0) 68%
        );
        transform: translateX(-130%);
        animation: voice-sheen 1.5s ease-in-out infinite;
        pointer-events: none;
      }

      /* Live waveform while recording — pinned to the button's right edge so
         the label keeps whatever room is left. */
      .voice-wave {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        flex: 0 0 auto;
        height: 15px;
        margin-left: auto;
        color: inherit;
      }
      .voice-wave i {
        display: block;
        width: 3px;
        height: 100%;
        border-radius: 3px;
        background: currentColor;
        transform-origin: center;
        animation: voice-wave 1s ease-in-out infinite;
      }

      .voice-hint {
        font-size: 12px;
        color: var(--app-ink-muted);
        flex: 1 1 auto;
      }

      .voice-processing {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex: 1 1 auto;
        min-width: 0;
        font-size: 12px;
      }
      .voice-spinner {
        display: block;
        width: 16px;
        height: 16px;
        flex: 0 0 auto;
        --mdc-circular-progress-active-indicator-color: var(--app-ink);
      }
      .voice-processing-text {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        background-image: linear-gradient(
          100deg,
          var(--app-ink-muted) 25%,
          var(--app-ink) 45%,
          var(--app-ink-muted) 65%
        );
        background-size: 200% 100%;
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
        animation: voice-shimmer-text 1.6s linear infinite;
      }

      /* Transcription received — confirm before anything is sent to the AI. */
      .voice-result {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        flex: 1 1 auto;
        min-width: 0;
      }
      .voice-transcript {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        flex: 1 1 180px;
        min-width: 0;
        padding: 6px 11px;
        border: 1px solid var(--app-hairline);
        border-radius: 12px;
        background: var(--app-accent-soft);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45);
      }
      .voice-ai-glyph {
        width: 14px;
        height: 14px;
        flex: 0 0 auto;
        color: var(--app-ink);
        opacity: 0.8;
      }
      .voice-transcript-text {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: -0.1px;
        line-height: 1.35;
        color: var(--app-ink);
      }
      .voice-confirm,
      .voice-cancel {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 13px;
        border-radius: 999px;
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: -0.1px;
        cursor: pointer;
        transition:
          box-shadow 0.2s ease,
          background-color 0.2s ease,
          border-color 0.2s ease,
          color 0.2s ease,
          transform 0.15s ease;
      }
      .voice-confirm {
        border: 1px solid transparent;
        background-color: var(--app-accent);
        background-image: linear-gradient(
          180deg,
          rgba(255, 255, 255, 0.18),
          rgba(255, 255, 255, 0) 55%
        );
        color: var(--app-ink-inverse);
        box-shadow:
          0 10px 18px -14px rgba(15, 17, 20, 0.9),
          inset 0 1px 0 rgba(255, 255, 255, 0.3);
      }
      .voice-confirm:hover {
        box-shadow:
          0 12px 20px -12px rgba(15, 17, 20, 0.9),
          inset 0 1px 0 rgba(255, 255, 255, 0.4);
      }
      .voice-confirm:active {
        transform: translateY(1px);
      }
      .voice-cancel {
        background: transparent;
        border: 1px solid var(--app-hairline);
        color: var(--app-ink-muted);
      }
      .voice-cancel:hover {
        background: var(--app-accent-soft);
        border-color: var(--app-ink);
        color: var(--app-ink);
      }
      .voice-cancel:active {
        transform: translateY(1px);
      }
      .voice-confirm:focus-visible,
      .voice-cancel:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .voice-action-icon {
        width: 13px;
        height: 13px;
      }

      .voice-error {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        padding: 5px 11px;
        border-radius: 999px;
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font-size: 12px;
        font-weight: 600;
      }
      .voice-error-icon {
        width: 14px;
        height: 14px;
        flex: 0 0 auto;
      }
      .voice-error > span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      @keyframes voice-breathe {
        0%,
        100% {
          box-shadow: 0 0 0 0 rgba(107, 114, 128, 0.38);
        }
        50% {
          box-shadow: 0 0 0 7px rgba(107, 114, 128, 0);
        }
      }
      @keyframes voice-wave {
        0%,
        100% {
          transform: scaleY(0.25);
          opacity: 0.55;
        }
        50% {
          transform: scaleY(1);
          opacity: 1;
        }
      }
      @keyframes voice-sheen {
        0% {
          transform: translateX(-130%);
        }
        60%,
        100% {
          transform: translateX(130%);
        }
      }
      @keyframes voice-shimmer-text {
        to {
          background-position: -200% 0;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .voice-ai-mark::after,
        .voice-ai-sheen,
        .voice-wave i,
        .voice-processing-text {
          animation: none;
        }
        /* The row swap snaps instead of sliding. */
        .upload-wrap,
        .ai-bar-row.is-voice-active .upload-wrap {
          transition-duration: 0s;
          transition-delay: 0s;
        }
      }
    `,
  ],
})
export class QuickAddSheetComponent {
  protected readonly NEW_CATEGORY = NEW_CATEGORY;
  protected readonly String = String;

  private readonly ref = inject(MatBottomSheetRef<QuickAddSheetComponent>);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly sheetData = inject<QuickAddSheetData | null>(MAT_BOTTOM_SHEET_DATA, {
    optional: true,
  });
  private readonly categoriesService = inject(CategoriesService);
  private readonly transactionsService = inject(TransactionsService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);
  private readonly billScanner = inject(BillScannerService);
  readonly theme = inject(ThemeService);
  private readonly dialog = inject(MatDialog);
  private readonly aiConsent = inject(AiConsentService);
  private readonly audioCapture = inject(AudioCaptureService);
  private readonly speechToText = inject(SpeechToTextService);
  private readonly voiceParser = inject(VoiceExpenseParserService);

  readonly txKind = signal<CategoryKind>(this.sheetData?.defaultKind ?? 'expense');
  readonly submitting = signal(false);
  readonly scanningBill = signal(false);
  readonly amount = signal<number | null>(null);
  readonly selectedCategoryId = signal<string | null>(null);
  readonly newCategoryName = signal('');
  /** True while the inline new-category input is creating its category —
   *  blocks a double-tap on Enter / ✓ from inserting the row twice. */
  readonly creatingCategory = signal(false);
  readonly notes = signal('');
  readonly scanProgress = signal(0);
  readonly voicePhase = signal<VoicePhase>('idle');
  readonly recordingVoice = computed(() => this.voicePhase() === 'listening');
  readonly processingVoice = computed(() => this.voicePhase() === 'processing');
  readonly voiceStatus = signal('');
  readonly voiceRawText = signal('');
  readonly voiceError = signal<string | null>(null);
  /** Waveform bars for the listening state (staggered by inline delay). Kept
   *  short so the label and the wave share the button on a 320px phone. */
  readonly waveBars = [0, 1, 2, 3, 4, 5];
  readonly sttBeta = environment.sttBeta;

  /**
   * Caption for the primary voice button. Voice and bill upload share one
   * bar, so the label names whichever capability is active — it is the
   * button's only flexible element and takes the ellipsis before the
   * waveform or the Upload bill action can be squeezed.
   */
  readonly aiLabel = computed(() => {
    if (this.scanningBill()) return 'AI Scanning…';
    if (this.processingVoice()) return 'Processing…';
    if (this.recordingVoice()) return 'Listening…';
    if (this.voicePhase() === 'transcription') return 'Transcript ready';
    return 'Tap to speak';
  });

  readonly paymentMode = signal<PaymentMode>('bank');
  readonly selectedBankAccountId = signal<string | null>(null);

  readonly bankAccountOptions = computed<SelectOption[]>(() => {
    return this.bankAccountsService.bankAccounts().map((acc) => ({
      value: acc.id,
      label: acc.is_primary
        ? `${acc.bank_name} (${acc.account_name}) ★`
        : `${acc.bank_name} (${acc.account_name})`,
      icon: 'landmark',
    }));
  });

  /** The horizontally scrolling category row — read after each render to
   *  keep the selected chip inside its visible window. */
  private readonly catScroll = viewChild<ElementRef<HTMLDivElement>>('catScroll');
  /** The inline input that replaces the "+ New category" chip. */
  private readonly newCatInput = viewChild<ElementRef<HTMLInputElement>>('newCatInput');
  private readonly injector = inject(Injector);

  constructor() {
    // Keep the selected chip on screen: the category row scrolls sideways,
    // so a selection made elsewhere (a quick chip, a voice preview) can land
    // outside the visible window. The scroll is horizontal only — never yank
    // the sheet vertically — and runs after the chips have rendered, when
    // their positions are final.
    effect(() => {
      const id = this.selectedCategoryId();
      if (!id) return;
      afterNextRender(
        () => {
          const box = this.catScroll()?.nativeElement;
          const chip = box?.querySelector('mat-chip-option.mdc-evolution-chip--selected');
          if (!box || !(chip instanceof HTMLElement)) return;
          const c = chip.getBoundingClientRect();
          const b = box.getBoundingClientRect();
          const pad = 20; // matches the row's side padding
          if (c.left < b.left + pad) {
            box.scrollBy({ left: c.left - b.left - pad, behavior: 'smooth' });
          } else if (c.right > b.right - pad) {
            box.scrollBy({ left: c.right - b.right + pad, behavior: 'smooth' });
          }
        },
        { injector: this.injector },
      );
    });

    // The "+ New category" chip swaps into an inline input — focus it as
    // soon as it renders so the keyboard opens without a second tap, with
    // the caret after any pre-filled suggestion (voice / AI picks).
    effect(() => {
      const pending = this.selectedCategoryId() === NEW_CATEGORY;
      if (!pending) return;
      afterNextRender(
        () => {
          const input = this.newCatInput()?.nativeElement;
          if (!input) return;
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        },
        { injector: this.injector },
      );
    });

    effect(() => {
      const primary = this.bankAccountsService.primaryAccount();
      // Default to the primary bank account only when none has been selected yet.
      // Never override the user's explicit payment-mode choice.
      if (primary && !this.selectedBankAccountId()) {
        this.selectedBankAccountId.set(primary.id);
      }
    });

    // Warn before discarding an unsaved voice transcript.
    effect(() => {
      const hasUnsavedTranscript =
        this.voicePhase() === 'transcription' && this.voiceRawText().trim().length > 0;
      const onBeforeUnload = (event: BeforeUnloadEvent): void => {
        if (!hasUnsavedTranscript) return;
        event.preventDefault();
        event.returnValue = '';
      };
      if (hasUnsavedTranscript) {
        window.addEventListener('beforeunload', onBeforeUnload);
      } else {
        window.removeEventListener('beforeunload', onBeforeUnload);
      }
      return () => window.removeEventListener('beforeunload', onBeforeUnload);
    });

    // Animate a pseudo-progress bar while scanning so the user knows work is
    // happening. It climbs to ~90% and holds until the real scan completes,
    // then jumps to 100% before being hidden.
    effect(() => {
      const scanning = this.scanningBill();
      if (!scanning) {
        this.scanProgress.set(0);
        return;
      }
      let progress = 0;
      const timer = setInterval(() => {
        if (!this.scanningBill()) {
          this.scanProgress.set(100);
          clearInterval(timer);
          return;
        }
        progress = Math.min(progress + 5, 90);
        this.scanProgress.set(progress);
      }, 250);
      return () => clearInterval(timer);
    });
  }

  setPaymentMode(mode: PaymentMode): void {
    this.paymentMode.set(mode);
    if (mode === 'bank' && !this.selectedBankAccountId()) {
      const primary = this.bankAccountsService.primaryAccount();
      if (primary) {
        this.selectedBankAccountId.set(primary.id);
      }
    }
  }

  /** The mode segment flips Cash ↔ Bank in place — one tap, same row. */
  togglePaymentMode(): void {
    this.setPaymentMode(this.paymentMode() === 'bank' ? 'cash' : 'bank');
  }

  /**
   * Accessible name for the mode segment. Its visible text only shows the
   * current mode, so the name also has to say what a tap will do.
   */
  readonly modeToggleAria = computed(() =>
    this.paymentMode() === 'bank'
      ? 'Payment mode: bank account. Tap to switch to cash.'
      : 'Payment mode: cash. Tap to switch to a bank account.',
  );

  /** How many transactions in the display list use each category (id → count). */
  readonly categoryUsage = computed<Map<string, number>>(() => {
    const usage = new Map<string, number>();
    for (const t of this.transactionsService.transactions()) {
      if (t.category_id) usage.set(t.category_id, (usage.get(t.category_id) ?? 0) + 1);
    }
    return usage;
  });

  readonly relevantCategories = computed<Category[]>(() => {
    const kind = this.txKind();
    const filtered = this.categoriesService.categories().filter((c) => {
      // Wallet spending is recorded through the wallet flow only — its system
      // category must not be offered for manual expenses.
      if (isWalletSpendingCategory(c)) return false;
      if (kind === 'savings') return isSavingsCategory(c);
      if (kind === 'expense') return c.kind === 'expense' && !isSavingsCategory(c);
      if (kind === 'income') return c.kind === 'income' && !isSavingsCategory(c);
      return false;
    });

    // Count how many transactions use each category, then sort most-used first.
    const usage = this.categoryUsage();

    return filtered.sort((a, b) => {
      const ba = usage.get(b.id) ?? 0;
      const aa = usage.get(a.id) ?? 0;
      if (ba !== aa) return ba - aa;
      return a.name.localeCompare(b.name);
    });
  });

  /**
   * Every category a spoken entry may land on.
   *
   * A voice transcript mixes income and expense in one go, so the flow must
   * offer both kinds: passing `relevantCategories()` (filtered by the sheet's
   * current txKind, expense by default) meant the parser never saw income
   * categories and the preview's Category select could only ever list expense
   * ones — which is why "payback" came back with no category.
   */
  readonly voiceCategories = computed<Category[]>(() =>
    this.categoriesService
      .categories()
      .filter((c) => !isSavingsCategory(c) && !isWalletSpendingCategory(c)),
  );

  /**
   * Recent entries worth repeating — one chip per category, showing that
   * category's most recent amount, capped at two.
   *
   * Reads the in-memory list the shell keeps refreshed (no extra query) and
   * keeps only repeatable sources (`manual`/`voice`) whose category still
   * exists, scoped to the sheet's current txKind so a chip can only ever fill
   * the kind of transaction currently on screen. The row is ordered by how
   * often each category is used (same count as the category chip list), so
   * the entry you repeat most is always the nearest tap.
   */
  readonly quickChips = computed<QuickChip[]>(() => {
    const kind = this.txKind();
    const usage = this.categoryUsage();
    const catMap = new Map(this.categoriesService.categories().map((c) => [c.id, c]));
    const seen = new Set<string>();
    const candidates: QuickChip[] = [];

    for (const t of this.transactionsService.transactions()) {
      if (!QUICK_CHIP_SOURCES.has(t.source)) continue;
      const cat = t.category_id ? catMap.get(t.category_id) : undefined;
      if (!cat || !this.belongsToTxKind(t, cat, kind)) continue;
      if (seen.has(cat.id)) continue;
      seen.add(cat.id);
      candidates.push({
        id: t.id,
        amount: t.amount,
        direction: t.direction,
        categoryId: cat.id,
        label: cat.name,
        icon: getCategoryIcon(cat.name),
      });
    }

    // Most-repeated category first. The list is already newest-first and
    // Array#sort is stable, so equal usage keeps recency order; the limit
    // applies after sorting so the two most-used categories win.
    candidates.sort((a, b) => (usage.get(b.categoryId) ?? 0) - (usage.get(a.categoryId) ?? 0));
    return candidates.slice(0, QUICK_CHIP_LIMIT);
  });

  /** Does this past entry belong on the tab the sheet is currently showing? */
  private belongsToTxKind(t: Transaction, cat: Category, kind: CategoryKind): boolean {
    const savings = isSavingsCategory(cat);
    if (kind === 'savings') return savings;
    if (savings) return false;
    if (kind === 'income') return t.direction === 'in' && cat.kind === 'income';
    return t.direction === 'out' && cat.kind === 'expense';
  }

  /** True when the form already matches this chip — the tap's "done" state. */
  isChipActive(chip: QuickChip): boolean {
    return this.selectedCategoryId() === chip.categoryId && this.amount() === chip.amount;
  }

  /**
   * Fills the form from a recent entry. Only amount and category are copied
   * (the chip already belongs to the sheet's current kind): payment mode,
   * bank account and notes keep whatever is currently set, and nothing is
   * saved until the user presses Save.
   */
  applyQuickChip(chip: QuickChip): void {
    this.amount.set(chip.amount);
    // Clear any in-progress new-category entry so the chip's category is the
    // only thing selected.
    this.newCategoryName.set('');
    this.selectedCategoryId.set(chip.categoryId);
  }

  readonly canSave = computed(() => {
    const amt = this.amount();
    if (!amt || amt <= 0) return false;
    if (this.selectedCategoryId() === NEW_CATEGORY && !this.newCategoryName().trim()) {
      return false;
    }
    if (
      this.paymentMode() === 'bank' &&
      this.bankAccountOptions().length > 0 &&
      !this.selectedBankAccountId()
    ) {
      return false;
    }
    return true;
  });

  readonly amountError = computed(() => {
    const amt = this.amount();
    if (amt === null || amt === undefined) return '';
    if (!Number.isFinite(amt)) return 'Enter a valid amount.';
    if (amt <= 0) return 'Amount must be greater than zero.';
    return '';
  });

  toNum(v: string | number | null): number | null {
    return typeof v === 'number' ? v : v ? Number(v) : null;
  }

  setTxKind(next: CategoryKind): void {
    if (this.txKind() === next) return;
    this.txKind.set(next);
    this.selectedCategoryId.set(null);
    this.newCategoryName.set('');
  }

  /**
   * Tries the AI's top category pick, then each ranked alternative, in order,
   * against the user's relevant categories (case-insensitive). On exact match
   * selects the existing category. On no match, pre-fills "+ New category"
   * with the top suggestion so the existing save flow creates it.
   */
  matchCategory(suggested: string | null, alternatives: string[]): void {
    const categories = this.relevantCategories();
    const candidates: string[] = [];
    if (suggested && suggested.trim()) candidates.push(suggested.trim());
    for (const alt of alternatives) {
      if (alt.trim()) candidates.push(alt.trim());
    }

    for (const candidate of candidates) {
      const match = categories.find((c) => c.name.toLowerCase() === candidate.toLowerCase());
      if (match) {
        this.selectedCategoryId.set(match.id);
        this.newCategoryName.set('');
        return;
      }
    }

    // No existing category matched — offer to create a new one with the top suggestion.
    this.selectedCategoryId.set(NEW_CATEGORY);
    if (suggested && suggested.trim()) {
      this.newCategoryName.set(suggested.trim());
    }
  }

  /**
   * Confirm the inline new-category input (Enter or the ✓ button): create
   * the category right away and select it, so the sheet holds a real
   * category id instead of deferring creation to save(). A same-name
   * category that already exists is selected rather than erroring.
   */
  async confirmNewCategory(): Promise<void> {
    if (this.selectedCategoryId() !== NEW_CATEGORY || this.creatingCategory()) return;
    const name = this.newCategoryName().trim();
    if (!name) {
      this.snack.open('Category name is required.', undefined, { duration: 3000 });
      return;
    }
    if (name.length > MAX_CATEGORY_NAME_LENGTH) {
      this.snack.open(
        `Category name must be ${MAX_CATEGORY_NAME_LENGTH} characters or less.`,
        undefined,
        { duration: 3000 },
      );
      return;
    }

    this.creatingCategory.set(true);
    try {
      const created = await this.categoriesService.create(name, this.txKind());
      // Never leave the input dangling without a selected category — a null
      // id would silently fall back to "Expense"/"Income" on save.
      if (!created?.id) throw new Error('Couldn’t create the category — please try again.');
      this.newCategoryName.set('');
      this.selectedCategoryId.set(created.id);
    } catch (e: unknown) {
      const message = (e instanceof Error ? e.message : String(e)).toLowerCase();
      const duplicate =
        message.includes('already exists')
          ? this.categoriesService
              .categories()
              .find(
                (c) =>
                  c.name.trim().toLowerCase() === name.toLowerCase() &&
                  c.kind === this.txKind(),
              )
          : undefined;
      if (duplicate) {
        this.newCategoryName.set('');
        this.selectedCategoryId.set(duplicate.id);
      } else {
        this.snack.open(
          errorText(e, 'Couldn’t create the category — please try again.'),
          'Dismiss',
          { duration: 4000 },
        );
      }
    } finally {
      this.creatingCategory.set(false);
    }
  }

  /** Escape on the inline input: drop the pending new-category entry. */
  cancelNewCategory(): void {
    this.newCategoryName.set('');
    if (this.selectedCategoryId() === NEW_CATEGORY) {
      this.selectedCategoryId.set(null);
    }
  }

  /**
   * Idempotency key for the form's current contents. A retry after a lost
   * response must present the same key so the database returns the row that
   * already committed instead of creating a duplicate transaction and
   * debiting the bank balance twice. Changing the form is a new logical
   * save and gets a fresh key, so an edit is never swallowed by a replay.
   */
  private saveRequestId: string | null = null;
  private saveRequestFingerprint: string | null = null;

  async save(): Promise<void> {
    if (!this.canSave() || this.submitting()) return;
    this.submitting.set(true);
    try {
      let categoryId: string | null = null;
      if (this.selectedCategoryId() === NEW_CATEGORY) {
        const newName = this.newCategoryName().trim();
        if (!newName) {
          this.snack.open('Category name is required.', undefined, { duration: 3000 });
          this.submitting.set(false);
          return;
        }
        if (newName.length > MAX_CATEGORY_NAME_LENGTH) {
          this.snack.open(
            `Category name must be ${MAX_CATEGORY_NAME_LENGTH} characters or less.`,
            undefined,
            { duration: 3000 },
          );
          this.submitting.set(false);
          return;
        }
        const created = await this.categoriesService.create(newName, this.txKind());
        // Never submit the transaction without the category the user just
        // entered — a null category_id would fall back to "Expense"/"Income".
        if (!created?.id) {
          throw new Error('Couldn’t create the category — please try again.');
        }
        categoryId = created.id;
      } else {
        categoryId = this.selectedCategoryId();
      }

      const direction: TxDirection = this.txKind() === 'income' ? 'in' : 'out';
      const mode = this.paymentMode();
      const bankAccountId = mode === 'bank' ? this.selectedBankAccountId() : null;

      const payload = {
        amount: Number(this.amount()),
        direction,
        category_id: categoryId,
        notes: this.notes(),
        payment_mode: mode,
        bank_account_id: bankAccountId,
      };

      await this.transactionsService.create({
        ...payload,
        idempotency_key: this.nextSaveRequestId(payload),
      });

      const message =
        this.txKind() === 'savings'
          ? 'Moved to savings.'
          : this.txKind() === 'income'
            ? 'Income recorded.'
            : 'Expense recorded.';

      this.snack.open(message, undefined, { duration: 2000 });
      this.ref.dismiss({ saved: true });
    } catch (e: unknown) {
      this.snack.open(errorText(e, 'Couldn’t save — please try again.'), 'Dismiss', {
        duration: 4000,
      });
      this.submitting.set(false);
    }
  }

  /**
   * Key for one logical save: stable across retries of an unchanged form,
   * regenerated as soon as any field differs from the previous attempt.
   */
  private nextSaveRequestId(payload: object): string {
    const fingerprint = JSON.stringify(payload);
    if (this.saveRequestId === null || fingerprint !== this.saveRequestFingerprint) {
      this.saveRequestId = generateUuid();
      this.saveRequestFingerprint = fingerprint;
    }
    return this.saveRequestId;
  }

  openStartingBalance(): void {
    this.ref.dismiss();
    this.bottomSheet.open(SetOpeningBalanceSheetComponent);
  }

  openBankAccounts(): void {
    this.ref.dismiss();
    void this.router.navigate(['/bank-accounts']);
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) {
      input.value = '';
      return;
    }

    const file = input.files[0];

    // Consent gate: the image is only sent to the external AI provider after
    // an explicit "Allow". Prompt on the first scan; remember the choice so
    // later scans skip the dialog. A prior decline re-prompts so the user can
    // reverse it. Declining keeps scanning blocked and leaves manual entry.
    if (!this.aiConsent.granted()) {
      const allowed = await openAiConsent(this.dialog);
      if (!allowed) {
        this.aiConsent.deny();
        input.value = '';
        this.snack.open('No problem — enter the amount and details manually.', undefined, {
          duration: 3000,
        });
        return;
      }
      this.aiConsent.grant();
    }

    this.scanningBill.set(true);

    try {
      const result = await this.billScanner.extractBill(file, undefined, {
        categories: this.relevantCategories(),
      });

      if (result.total_amount) {
        const cleaned = result.total_amount.replace(/[^0-9.]/g, '');
        const num = parseFloat(cleaned);
        if (!isNaN(num) && num > 0) {
          this.amount.set(num);
        }
      }

      if (result.title) {
        this.notes.set(result.title);
      }

      // Auto-match the AI-suggested category against the user's categories.
      if (result.category_name || result.category_alternatives.length > 0) {
        this.matchCategory(result.category_name, result.category_alternatives);
      }

      let statusMsg: string;
      let snackDuration = 3500;
      const failure = this.billScanner.scanFailureText(result);
      if (failure) {
        // Nothing usable came back — the shared line shows the model's actual
        // reply so the failure is diagnosable from a phone (no devtools
        // needed); the user can screenshot it for support.
        statusMsg = failure;
        snackDuration = 8000;
      } else {
        statusMsg =
          `Bill scanned: ${result.title ?? ''} ${result.total_amount ? '₹' + result.total_amount : ''}`.trim();
      }

      this.snack.open(statusMsg, 'OK', { duration: snackDuration });
    } catch (err: unknown) {
      this.snack.open(errorText(err, 'Failed to scan bill image.'), 'Dismiss', {
        duration: 4000,
      });
    } finally {
      this.scanningBill.set(false);
      input.value = '';
    }
  }

  async onVoiceRecord(): Promise<void> {
    const phase = this.voicePhase();
    if (phase === 'processing' || phase === 'transcription') return;

    if (phase === 'listening') {
      await this.stopVoiceRecording();
      return;
    }

    await this.startVoiceRecording();
  }

  /** Opens the mic for a fresh recording. */
  private async startVoiceRecording(): Promise<void> {
    // Consent gate: audio is sent to an external STT provider.
    if (!this.aiConsent.granted()) {
      const allowed = await openAiConsent(this.dialog);
      if (!allowed) {
        this.aiConsent.deny();
        this.snack.open('No problem — enter the details manually.', undefined, { duration: 3000 });
        return;
      }
      this.aiConsent.grant();
    }

    this.voicePhase.set('listening');
    this.voiceRawText.set('');
    this.voiceError.set(null);
    try {
      await this.audioCapture.startRecording();
    } catch (err: unknown) {
      this.voicePhase.set('idle');
      this.voiceError.set(errorText(err, 'Voice input unavailable.'));
    }
  }

  /** Stops the microphone and hands the captured audio to transcription. */
  private async stopVoiceRecording(): Promise<void> {
    this.voicePhase.set('processing');
    this.voiceStatus.set('Stopping recording…');
    try {
      const result = await this.audioCapture.stopRecording();
      await this.transcribeVoiceAudio(result.blob);
    } catch (err: unknown) {
      this.voicePhase.set('idle');
      this.voiceError.set(errorText(err, 'Failed to record audio.'));
    } finally {
      // Always drop the status line — even on failure — so the bar never looks stuck.
      this.voiceStatus.set('');
    }
  }

  /**
   * Speech-to-text only. The transcript is deliberately parked in the
   * `transcription` phase: nothing is sent to the AI parser until the user
   * presses Confirm (Cancel throws it away and returns to idle).
   */
  private async transcribeVoiceAudio(blob: Blob): Promise<void> {
    this.voiceStatus.set('Transcribing what you said…');
    let transcript: string;
    try {
      transcript = await this.speechToText.transcribe(blob, {
        languageCode: typeof navigator !== 'undefined' ? navigator.language : undefined,
      });
    } catch (err: unknown) {
      this.voicePhase.set('idle');
      this.voiceError.set(errorText(err, 'Could not transcribe audio.'));
      return;
    }

    if (!transcript || !transcript.trim()) {
      this.voicePhase.set('idle');
      this.voiceError.set('No speech detected. Please try again or enter manually.');
      return;
    }

    this.voiceRawText.set(transcript);
    this.voiceError.set(null);
    this.voicePhase.set('transcription');
  }

  /** Confirm action: send the recognised text to the AI and show the preview. */
  confirmVoiceTranscript(): void {
    const transcript = this.voiceRawText().trim();
    if (!transcript) return;
    void this.parseAndPreviewVoice(transcript);
  }

  /**
   * Cancel action: throw the transcript away and drop back to the idle bar.
   * It deliberately does not re-open the microphone — cancel means "I'm
   * done with voice", so the next tap on the bar is what starts a new
   * recording. (Retry used to live here; it was replaced to keep the
   * transcript row at two actions.)
   */
  cancelVoice(): void {
    this.voicePhase.set('idle');
    this.voiceRawText.set('');
    this.voiceError.set(null);
    this.voiceStatus.set('');
  }

  private async parseAndPreviewVoice(transcript: string): Promise<void> {
    this.voicePhase.set('processing');
    this.voiceError.set(null);
    this.voiceStatus.set('Reading your entries…');

    let entries: VoiceEntry[];
    try {
      entries = (await this.voiceParser.parse(transcript, this.voiceCategories())).entries;
    } catch (err: unknown) {
      this.voiceStatus.set('');
      this.voicePhase.set('transcription');
      this.voiceError.set(errorText(err, 'Failed to parse voice entries.'));
      return;
    }

    if (entries.length === 0) {
      this.voiceStatus.set('');
      this.voicePhase.set('transcription');
      this.voiceError.set('No entries could be parsed from what you said.');
      return;
    }

    this.voiceStatus.set('Opening preview…');
    const ref = this.dialog.open<VoicePreviewComponent, VoicePreviewData, VoiceEntry[]>(
      VoicePreviewComponent,
      {
        data: {
          rawText: transcript,
          entries,
          // Both income and expense categories — a transcript can hold either.
          categories: this.voiceCategories(),
          // Only this sheet can dismiss itself and route to the account list.
          onAddBankAccount: () => this.openBankAccounts(),
        },
      },
    );

    const confirmed = await firstValueFrom(ref.afterClosed());
    this.voiceStatus.set('');

    if (!confirmed || confirmed.length === 0) {
      // Preview dismissed — keep the transcript so it can be re-confirmed.
      this.voicePhase.set('transcription');
      return;
    }

    await this.saveVoiceEntries(confirmed);
  }

  private async saveVoiceEntries(entries: VoiceEntry[]): Promise<void> {
    const errors: string[] = [];
    for (const entry of entries) {
      try {
        let categoryId: string | null = null;
        if (entry.category) {
          const match = this.voiceCategories().find(
            (c) => c.name.toLowerCase() === entry.category!.toLowerCase(),
          );
          if (!match) {
            const created = await this.categoriesService.create(
              entry.category,
              entry.direction === 'in' ? 'income' : 'expense',
            );
            if (created?.id) categoryId = created.id;
          } else {
            categoryId = match.id;
          }
        }

        await this.transactionsService.create({
          amount: entry.amount,
          direction: entry.direction,
          category_id: categoryId,
          notes: entry.notes,
          // Carried over from the preview dialog's Payment Mode choice; entries
          // that never picked one (older callers) stay on cash as before.
          payment_mode: entry.payment_mode ?? 'cash',
          bank_account_id: entry.payment_mode === 'bank' ? (entry.bank_account_id ?? null) : null,
          source: 'voice',
        });
      } catch (err: unknown) {
        errors.push(errorText(err, 'Failed to save an entry.'));
      }
    }

    this.voicePhase.set('idle');
    this.voiceRawText.set('');
    this.voiceError.set(null);

    if (errors.length > 0) {
      this.snack.open(errors.join('; '), 'Dismiss', { duration: 5000 });
      return;
    }

    this.snack.open(
      `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} added.`,
      undefined,
      { duration: 2500 },
    );
    this.ref.dismiss({ saved: true });
  }

  close(): void {
    const hasUnsavedTranscript =
      this.voicePhase() === 'transcription' && this.voiceRawText().trim().length > 0;
    if (hasUnsavedTranscript) {
      const confirmed = window.confirm(
        'You have an unsaved voice transcript. Discard it and close this sheet?',
      );
      if (!confirmed) return;
    }
    this.ref.dismiss();
  }
}
