import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';

import { MpinKeypadComponent, MpinLength } from '../../shared/components/mpin-keypad.component';
import { MpinService } from '../../core/services/mpin.service';
import { getErrorMessage } from '../../shared/utils/error-utils';
import { ToastService } from '../../core/ui/toast.service';
import { AppNoticeComponent } from '../../shared/components/app-notice.component';
import { OverlayShellComponent } from '../../shared/components/overlay-shell.component';

export type MpinDialogMode = 'setup' | 'change' | 'disable' | 'reset';

export interface MpinDialogData {
  mode: MpinDialogMode;
}

type Stage = 'verify' | 'enter' | 'confirm';

/**
 * Setup / change / disable / forgot-reset dialog for the App Lock MPIN.
 *
 * Stage flows:
 *   setup   : enter → confirm        (MPIN is always 6 digits)
 *   change  : verify (current) → enter → confirm
 *   disable : verify (current) → close(true)
 *   reset   : enter → confirm            (no old PIN — launched from the
 *             lock screen, so an active login session authorizes it)
 *
 * The keypad is re-created per stage (fresh digit shuffle) and after every
 * failed attempt. PIN values live only in signals here and in the Web Crypto
 * call — never logged, never stored in plain text.
 *
 * Security: MPIN is always 6 digits and stored as a PBKDF2-SHA256 verifier
 * (600k iterations, 16-byte salt) in localStorage. See mpin.service.ts for
 * the client-side storage risk note.
 */
@Component({
  selector: 'app-mpin-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MpinKeypadComponent, AppNoticeComponent, OverlayShellComponent],
  template: `
    <app-overlay-shell
      mode="sheet"
      [title]="title()"
      [subtitle]="subtitle()"
      [icon]="icon()"
      [iconTone]="data.mode === 'disable' ? 'danger' : 'accent'"
      maxWidth="380px"
      [showPrimary]="false"
      [loading]="busy()"
      (cancelClick)="ref.dismiss(false)"
    >
      @if (error(); as error) {
        <app-notice type="error" icon="alert-circle" [message]="error" />
      }

      @if (stage() === 'verify' || stage() === 'enter' || stage() === 'confirm') {
        <!-- One view per tick: re-created (new shuffle) whenever the stage
             or a failed attempt bumps the counter. -->
        @for (tick of [keypadTick()]; track tick) {
          <app-mpin-keypad
            [length]="entryLength()"
            [disabled]="busy()"
            (completed)="onCompleted($event)"
          />
        }
      }
    </app-overlay-shell>
  `,
})
export class MpinDialogComponent {
  readonly ref = inject<MatBottomSheetRef<MpinDialogComponent, boolean>>(MatBottomSheetRef);
  readonly data = inject<MpinDialogData>(MAT_BOTTOM_SHEET_DATA);

  private readonly toast = inject(ToastService);
  private readonly mpin = inject(MpinService);

  readonly stage = signal<Stage>(
    this.data.mode === 'setup' || this.data.mode === 'reset' ? 'enter' : 'verify',
  );
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** Re-created (re-shuffled) whenever bumped — stage changes & failed tries. */
  readonly keypadTick = signal(0);
  /** The MPIN length currently being entered (always 6 digits). */
  readonly entryLength = signal<MpinLength>(this.mpin.pinLength());

  @ViewChild(MpinKeypadComponent) private keypad?: MpinKeypadComponent;
  private firstPin: string | null = null;

  readonly icon = computed(() => {
    switch (this.data.mode) {
      case 'setup':
        return 'lock';
      case 'change':
        return 'key-round';
      case 'disable':
        return 'lock-open';
      case 'reset':
        return 'shield';
    }
  });

  readonly title = computed(() => {
    const mode = this.data.mode;
    const stage = this.stage();
    if (mode === 'setup') {
      return stage === 'enter' ? 'Enter a new MPIN' : 'Confirm your MPIN';
    }
    if (mode === 'change') {
      return stage === 'verify'
        ? 'Enter your current MPIN'
        : stage === 'enter'
          ? 'Enter a new MPIN'
          : 'Confirm your new MPIN';
    }
    if (mode === 'disable') return 'Enter your current MPIN';
    return stage === 'enter' ? 'Choose a new MPIN' : 'Confirm your MPIN';
  });

  readonly subtitle = computed<string | null>(() => {
    const mode = this.data.mode;
    const stage = this.stage();
    if (mode === 'disable') return 'Turning off App Lock requires your current MPIN.';
    if (mode === 'reset') {
      return stage === 'enter'
        ? 'You’re signed in, so you can set a new MPIN without the old one.'
        : 'Enter the same MPIN again to confirm.';
    }
    if (mode === 'setup') {
      return stage === 'enter' ? 'Choose a 6-digit MPIN.' : 'Enter the same MPIN again to confirm.';
    }
    if (mode === 'change') {
      return stage === 'enter' ? 'Enter a new MPIN.' : 'Enter the same MPIN again to confirm.';
    }
    return null;
  });

  // ------------------------------------------------------------- stages

  async onCompleted(pin: string): Promise<void> {
    if (this.busy()) return;
    const stage = this.stage();
    this.error.set(null);

    if (stage === 'verify') {
      this.busy.set(true);
      try {
        const result = await this.mpin.verify(pin);
        if (result.ok) {
          if (this.data.mode === 'disable') {
            this.mpin.disable();
            this.toast.success('App Lock turned off.');
            this.ref.dismiss(true);
            return;
          }
          this.stage.set('enter');
          this.entryLength.set(this.mpin.pinLength());
          this.bumpKeypad();
        } else if (result.lockUntil !== null && result.lockUntil > Date.now()) {
          const seconds = Math.ceil((result.lockUntil - Date.now()) / 1000);
          this.error.set(`Too many attempts — try again in ${seconds}s.`);
          this.rejectKeypad();
        } else {
          this.error.set(
            `Incorrect MPIN — ${result.attemptsLeft} attempt${result.attemptsLeft === 1 ? '' : 's'} left.`,
          );
          this.rejectKeypad();
        }
      } finally {
        this.busy.set(false);
      }
      return;
    }

    if (stage === 'enter') {
      this.firstPin = pin;
      this.stage.set('confirm');
      this.bumpKeypad();
      return;
    }

    // stage === 'confirm'
    if (pin !== this.firstPin) {
      this.firstPin = null;
      this.error.set('MPINs didn’t match — start again.');
      this.stage.set('enter');
      this.bumpKeypad();
      return;
    }

    this.busy.set(true);
    try {
      await this.mpin.setPin(pin);
      this.toast.success(this.data.mode === 'change' ? 'MPIN changed.' : 'App Lock enabled.');
      this.ref.dismiss(true);
    } catch (err: unknown) {
      this.error.set(getErrorMessage(err, 'Couldn’t save the MPIN.'));
      this.stage.set('enter');
      this.firstPin = null;
      this.bumpKeypad();
    } finally {
      this.busy.set(false);
    }
  }

  /** Shake + re-shuffle after a wrong PIN (keypad handles its own reset). */
  private rejectKeypad(): void {
    this.keypad?.reject();
  }

  private bumpKeypad(): void {
    this.keypadTick.update((n) => n + 1);
  }
}
