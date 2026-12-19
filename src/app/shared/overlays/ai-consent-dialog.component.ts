import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { OverlayShellComponent } from './overlay-shell.component';

/**
 * Explicit consent prompt shown before a receipt image is sent to an
 * external AI provider for scanning.
 *
 * Returns `true` from `openAiConsent()` only when the user taps "Allow".
 * Any other outcome (cancel, backdrop click, Escape) resolves to `false`,
 * so scanning stays blocked unless consent is explicitly given.
 */
@Component({
  selector: 'app-ai-consent-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [OverlayShellComponent],
  template: `
    <app-overlay-shell
      mode="dialog"
      title="Scan receipts with AI?"
      subtitle="How rūpa reads your receipt photos."
      maxWidth="480px"
      cancelLabel="Don’t allow"
      primaryLabel="Allow"
      (cancelClick)="close(false)"
      (primaryClick)="close(true)"
    >
      <div class="consent-body">
        <p>
          To read the amount and merchant, rūpa sends the photo you choose to an
          <strong>external AI provider</strong>.
        </p>
        <ul>
          <li>The image leaves this device and is processed by that provider.</li>
          <li>
            Only the extracted text (merchant &amp; total) comes back — the image isn’t stored by
            rūpa.
          </li>
          <li>You can change this choice later in Settings.</li>
        </ul>
        <p class="decline-note">
          Prefer not to? Choose <strong>Don’t allow</strong> and enter the details manually instead.
        </p>
      </div>
    </app-overlay-shell>
  `,
  styles: [
    `
      .consent-body {
        color: var(--app-ink-muted);
        font-size: 14px;
        line-height: 1.5;
      }
      .consent-body p {
        margin: 0 0 10px;
      }
      .consent-body ul {
        margin: 0 0 10px;
        padding-left: 18px;
      }
      .consent-body li {
        margin-bottom: 4px;
      }
      .consent-body strong {
        color: var(--app-ink);
      }
      .decline-note {
        margin-bottom: 0 !important;
        font-size: 13px;
      }
    `,
  ],
})
export class AiConsentDialogComponent {
  private readonly ref = inject<MatDialogRef<AiConsentDialogComponent, boolean>>(MatDialogRef);

  close(result: boolean): void {
    this.ref.close(result);
  }
}

/**
 * Opens the AI consent dialog and resolves `true` only on an explicit "Allow".
 */
export function openAiConsent(
  dialog: import('@angular/material/dialog').MatDialog,
): Promise<boolean> {
  return new Promise((resolve) => {
    const ref = dialog.open<AiConsentDialogComponent, unknown, boolean>(AiConsentDialogComponent);
    ref.afterClosed().subscribe((r) => resolve(r === true));
  });
}
