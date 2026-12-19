import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { LucideAngularModule } from 'lucide-angular';

import {
  DataTransferService,
  IMPORT_CONFIRM,
  ImportCounts,
} from '../../core/services/data-transfer.service';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { getErrorMessage } from '../../shared/utils/error-utils';
import { ToastService } from '../../core/ui/toast.service';
import { AppNoticeComponent } from '../../shared/components/app-notice.component';
import { OverlayShellComponent } from '../../shared/components/overlay-shell.component';

type Stage = 'preview' | 'confirm' | 'done';

@Component({
  selector: 'app-import-data-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    LucideAngularModule,
    TextFieldComponent,
    AppNoticeComponent,
    OverlayShellComponent,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      [customFooter]="true"
      [title]="title()"
      [subtitle]="subtitle()"
      maxWidth="420px"
    >
      @if (error(); as err) {
        <app-notice type="error" icon="alert-circle" [message]="err" />
      }

      @if (stage() === 'preview') {
        <p class="hint">
          Choose an exported file produced by Rupa. Every sheet in the workbook will be restored,
          replacing all data in this account. IDs are preserved exactly as exported.
        </p>
        <input
          type="file"
          accept=".xlsx"
          #fileInput
          (change)="onFileSelected($event)"
          class="hidden-input"
        />
        <button
          mat-flat-button
          type="button"
          class="pill-btn"
          [disabled]="busy()"
          (click)="fileInput.click()"
        >
          <lucide-icon name="upload" /> Choose file…
        </button>

        @if (counts(); as c) {
          <div class="preview-card">
            <h3 class="preview-title">Sheets in file</h3>
            <ul class="preview-list">
              @for (entry of sheetEntries(); track entry.table) {
                <li class="preview-row">
                  <span class="preview-table">{{ entry.table }}</span>
                  <span class="preview-count">{{ entry.count }}</span>
                </li>
              }
            </ul>
            <p class="preview-total">
              Total: {{ totalRows() }} row{{ totalRows() === 1 ? '' : 's' }}
            </p>
          </div>

          @if (accountHasData()) {
            <div class="warning-card">
              <lucide-icon name="alert-triangle" />
              <span class="warning-text">
                This account already has data. Importing will
                <strong>wipe and replace</strong> everything.
              </span>
            </div>
          }

          <app-text-field
            label="Type IMPORT to confirm"
            placeholder="IMPORT"
            leadIcon="alert-circle"
            [value]="confirmText()"
            (valueChange)="confirmText.set($any($event) ?? '')"
            (enter)="execute()"
          />
        }
      }

      @if (stage() === 'confirm') {
        <div class="summary">
          <p class="summary-title">
            Importing {{ totalRows() }} row{{ totalRows() === 1 ? '' : 's' }} across
            {{ sheetEntries().length }} sheets
          </p>
        </div>
        <p class="hint strong">This cannot be undone. Recovery is not possible after import.</p>
      }

      @if (stage() === 'done') {
        <div class="done-card">
          <lucide-icon name="check-circle" class="done-icon" />
          <h3 class="done-title">Import complete</h3>
          <p class="done-hint">
            Your data has been restored. The app will reload so every service starts from the
            imported data.
          </p>
        </div>
      }
      <ng-container overlay-actions>
        <button mat-button type="button" class="cancel-btn" [disabled]="busy()" (click)="back()">
          {{ stage() === 'preview' ? 'Cancel' : 'Back' }}
        </button>

        @if (stage() === 'preview') {
          <button
            mat-flat-button
            color="primary"
            type="button"
            [disabled]="busy() || !counts() || !canImport()"
            (click)="goToConfirm()"
          >
            Import
          </button>
        } @else if (stage() === 'confirm') {
          <button
            mat-flat-button
            class="danger-flat"
            type="button"
            [disabled]="busy() || !canExecute()"
            (click)="execute()"
          >
            @if (busy()) {
              Importing…
            } @else {
              Import now
            }
          </button>
        }
      </ng-container>
    </app-overlay-shell>
  `,
  styles: [
    `
      .hint {
        margin: 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.45;
      }
      .hint strong {
        color: var(--app-ink);
        font-weight: 500;
      }

      .hidden-input {
        display: none;
      }

      .preview-card {
        padding: 12px;
        border-radius: 12px;
        background: var(--app-input-bg);
      }
      .preview-title {
        margin: 0 0 8px;
        font-size: 12.5px;
        font-weight: 700;
        color: var(--app-ink);
      }
      .preview-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .preview-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12.5px;
        color: var(--app-ink);
      }
      .preview-table {
        font-weight: 600;
      }
      .preview-count {
        color: var(--app-ink-muted);
      }
      .preview-total {
        margin: 8px 0 0;
        font-size: 12px;
        font-weight: 600;
        color: var(--app-ink-muted);
      }

      .warning-card {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 12px;
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font-size: 12px;
        font-weight: 600;
        line-height: 1.35;
      }
      .warning-card lucide-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 auto;
        margin-top: 1px;
      }

      .summary {
        padding: 12px;
        border-radius: 12px;
        background: var(--app-input-bg);
      }
      .summary-title {
        margin: 0;
        font-size: 12.5px;
        font-weight: 700;
        color: var(--app-ink);
      }

      .done-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 16px;
        text-align: center;
      }
      .done-icon {
        width: 44px;
        height: 44px;
        color: var(--app-positive);
      }
      .done-title {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
        color: var(--app-ink);
      }
      .done-hint {
        margin: 0;
        font-size: 12.5px;
        color: var(--app-ink-muted);
        line-height: 1.45;
      }

      .danger-flat {
        background: var(--app-negative, #dc2626) !important;
        color: #fff !important;
      }
      .pill-btn {
        border-radius: 999px;
      }
    `,
  ],
})
export class ImportDataDialogComponent {
  readonly ref = inject<MatBottomSheetRef<ImportDataDialogComponent, boolean>>(MatBottomSheetRef);
  private readonly toast = inject(ToastService);
  private readonly dataTransfer = inject(DataTransferService);

  readonly stage = signal<Stage>('preview');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly confirmText = signal('');

  readonly counts = signal<ImportCounts | null>(null);
  readonly accountHasData = signal(false);
  private readonly selectedFile = signal<File | null>(null);

  readonly sheetEntries = computed(() => {
    const c = this.counts();
    if (!c) return [];
    return Object.entries(c)
      .map(([table, count]) => ({ table, count }))
      .sort((a, b) => a.table.localeCompare(b.table));
  });

  readonly totalRows = computed(() => {
    const c = this.counts();
    if (!c) return 0;
    return Object.values(c).reduce((sum, n) => sum + n, 0);
  });

  readonly canImport = computed(() => !!this.counts() && this.totalRows() > 0);
  readonly canExecute = computed(() => this.confirmText().trim() === 'IMPORT' && this.canImport());

  readonly title = computed(() => {
    switch (this.stage()) {
      case 'preview':
        return 'Import data';
      case 'confirm':
        return 'Confirm import';
      case 'done':
        return 'Import complete';
    }
  });

  readonly subtitle = computed(() => {
    switch (this.stage()) {
      case 'preview':
        return 'Select an exported .xlsx file to restore all data into this account.';
      case 'confirm':
        return 'Typing IMPORT confirms you want to wipe and replace all data.';
      case 'done':
        return 'All data has been restored.';
    }
  });

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;

    this.busy.set(true);
    this.error.set(null);
    this.counts.set(null);

    try {
      const alreadyHasData = await this.dataTransfer.accountHasData();
      this.accountHasData.set(alreadyHasData);
      this.selectedFile.set(file);

      // Read the file to get sheet counts without importing yet.
      const XLSX = await import('xlsx');
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array', cellStyles: false });

      const counts: ImportCounts = {};
      for (const sheetName of workbook.SheetNames) {
        const ws = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws) as unknown[];
        if (sheetName !== 'Meta') counts[sheetName] = rows.length;
      }
      this.counts.set(counts);
    } catch (err: unknown) {
      this.error.set(getErrorMessage(err, 'Could not read the export file.'));
    } finally {
      this.busy.set(false);
    }
  }

  goToConfirm(): void {
    if (!this.canImport()) return;
    this.error.set(null);
    this.confirmText.set('');
    this.stage.set('confirm');
  }

  async execute(): Promise<void> {
    if (this.busy() || !this.canExecute()) return;

    // Re-select the file: the dialog does not hold the File object, so we
    // re-trigger the file input through the Settings page. Instead, store
    // the file on first selection and reuse it here.
    const file = this.selectedFile();
    if (!file) {
      this.error.set('No file selected. Please choose an export file again.');
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      await this.dataTransfer.importXlsx(file);
      this.toast.success('Your data has been imported.');
      this.stage.set('done');
      this.dataTransfer.reloadAfterImport();
    } catch (err: unknown) {
      this.error.set(getErrorMessage(err, 'Could not import your data.'));
      this.busy.set(false);
    }
  }

  back(): void {
    if (this.busy()) return;
    this.error.set(null);
    if (this.stage() === 'confirm') {
      this.stage.set('preview');
      return;
    }
    this.ref.dismiss(false);
  }
}
