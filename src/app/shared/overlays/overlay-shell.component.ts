import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatDialogModule } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';

import { SheetDragCloseDirective } from '../directives/sheet-drag-close.directive';
import { FormActionsComponent } from '../forms/form-actions.component';

export type OverlayMode = 'dialog' | 'sheet';
export type OverlayIconTone = 'accent' | 'danger' | 'warning' | 'neutral';

/**
 * Single unified shell for every dialog and bottom sheet in the app.
 *
 * - `mode="dialog"` renders a Material dialog frame (`mat-dialog-title`,
 *   scrollable `mat-dialog-content`, and `mat-dialog-actions` footer).
 * - `mode="sheet"` renders a bottom sheet with drag-to-close handle, header,
 *   body, and a full-bleed sticky `.actions` footer pinned to the 80vh sheet.
 *
 * By default the footer renders `<app-form-actions>` automatically; pass
 * `[customFooter]="true"` and project `[overlay-actions]` for multi-step
 * wizards (e.g. import/reset data).
 */
@Component({
  selector: 'app-overlay-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    MatDialogModule,
    LucideAngularModule,
    SheetDragCloseDirective,
    FormActionsComponent,
  ],
  template: `
    <ng-template #headerExtraTpl>
      <ng-content select="[overlay-header-extra]" />
    </ng-template>
    <ng-template #bodyTpl>
      <ng-content />
    </ng-template>
    <ng-template #customActionsTpl>
      <ng-content select="[overlay-actions]" />
    </ng-template>
    <ng-template #defaultActionsTpl>
      <app-form-actions
        [cancelLabel]="cancelLabel()"
        [primaryLabel]="primaryLabel()"
        [loadingLabel]="loadingLabel()"
        [loading]="loading()"
        [primaryDisabled]="primaryDisabled()"
        [primaryType]="primaryType()"
        [primaryColor]="primaryColor()"
        [showCancel]="showCancel()"
        [showPrimary]="showPrimary()"
        (cancelClick)="cancelClick.emit()"
        (primaryClick)="primaryClick.emit()"
      />
    </ng-template>

    @if (mode() === 'sheet') {
      <div class="sheet">
        <div appSheetDragClose></div>
        @if (showHeader()) {
          <header class="sheet-header">
            @if (icon()) {
              <div
                class="overlay-icon overlay-icon--sheet"
                [attr.data-tone]="iconTone()"
                aria-hidden="true"
              >
                <lucide-icon [name]="icon()!" />
              </div>
            }
            <div class="overlay-title-group">
              @if (title()) {
                <h2>{{ title() }}</h2>
              }
              @if (subtitle()) {
                <p class="subtitle">{{ subtitle() }}</p>
              }
            </div>
            <ng-container [ngTemplateOutlet]="headerExtraTpl" />
          </header>
        }

        <ng-container [ngTemplateOutlet]="bodyTpl" />

        @if (showFooter()) {
          <div class="actions">
            @if (customFooter()) {
              <ng-container [ngTemplateOutlet]="customActionsTpl" />
            } @else {
              <ng-container [ngTemplateOutlet]="defaultActionsTpl" />
            }
          </div>
        }
      </div>
    } @else {
      <div class="dialog-shell" [style.max-width]="maxWidth()">
        @if (showHeader()) {
          <header class="dialog-shell__header">
            @if (icon()) {
              <div class="overlay-icon" [attr.data-tone]="iconTone()" aria-hidden="true">
                <lucide-icon [name]="icon()!" />
              </div>
            }
            <div class="overlay-title-group">
              <h2 mat-dialog-title class="dialog-shell__title">{{ title() }}</h2>
              @if (subtitle()) {
                <p class="dialog-shell__subtitle">{{ subtitle() }}</p>
              }
            </div>
            <ng-container [ngTemplateOutlet]="headerExtraTpl" />
          </header>
        }

        <mat-dialog-content
          class="dialog-shell__content"
          [class.dialog-shell__content--flush]="!padded()"
        >
          <ng-container [ngTemplateOutlet]="bodyTpl" />
        </mat-dialog-content>

        @if (showFooter()) {
          <mat-dialog-actions align="end" class="dialog-shell__actions">
            @if (customFooter()) {
              <ng-container [ngTemplateOutlet]="customActionsTpl" />
            } @else {
              <ng-container [ngTemplateOutlet]="defaultActionsTpl" />
            }
          </mat-dialog-actions>
        }
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }

      /* Shared icon tile & title copy */
      .overlay-icon {
        display: grid;
        place-items: center;
        flex: 0 0 auto;
        width: 38px;
        height: 38px;
        border-radius: 12px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .overlay-icon--sheet {
        width: 42px;
        height: 42px;
        border-radius: 13px;
      }
      .overlay-icon[data-tone='danger'] {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .overlay-icon[data-tone='warning'] {
        background: var(--app-savings-soft);
        color: var(--app-savings);
      }
      .overlay-icon[data-tone='neutral'] {
        background: var(--app-bg-hover);
        color: var(--app-ink-muted);
      }
      .overlay-icon lucide-icon {
        width: 19px;
        height: 19px;
      }
      .overlay-icon--sheet lucide-icon {
        width: 21px;
        height: 21px;
      }
      .overlay-title-group {
        min-width: 0;
        flex: 1 1 auto;
      }

      /* Dialog mode */
      .dialog-shell {
        padding: 4px;
        background: var(--app-surface);
        color: var(--app-ink);
        font-family: inherit;
      }
      .dialog-shell__header {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 16px 16px 14px;
        border-bottom: 1px solid var(--app-hairline);
      }
      .dialog-shell__title {
        margin: 0 !important;
        padding: 0 !important;
        color: var(--app-ink) !important;
        font-size: 18px !important;
        font-weight: 700 !important;
        line-height: 1.25 !important;
      }
      .dialog-shell__subtitle {
        margin: 4px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.35;
      }
      .dialog-shell__content {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 16px !important;
        max-height: 75vh;
        min-width: min(300px, 80vw);
      }
      .dialog-shell__content--flush {
        padding: 0 !important;
      }
      .dialog-shell__actions {
        gap: 8px;
        padding: 10px 16px 14px !important;
        border-top: 1px solid var(--app-hairline);
      }
      .dialog-shell__actions ::ng-deep button {
        border-radius: 999px;
      }

      /* Sheet mode */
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
      .sheet-header h2 {
        margin: 0;
        font-size: 17px;
        font-weight: 700;
        color: var(--app-ink);
      }
      .subtitle {
        margin: 4px 0 0;
        font-size: 12px;
        line-height: 1.35;
        color: var(--app-ink-muted);
      }
      /* Actions stay reachable: the bottom-sheet container is what scrolls
         (max-height 80vh), so the row pins to its bottom while long forms
         pass underneath. Full-bleed via the sheet's 20px side padding. */
      .actions {
        position: sticky;
        bottom: 0;
        z-index: 1;
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin: 4px -20px 0;
        padding: 12px 20px;
        background: var(--app-surface);
        border-top: 1px solid var(--app-hairline);
      }
      .actions ::ng-deep button {
        border-radius: 999px;
      }
    `,
  ],
})
export class OverlayShellComponent {
  readonly mode = input<OverlayMode>('dialog');
  readonly title = input<string | null>(null);
  readonly subtitle = input<string | null>(null);
  readonly icon = input<string | null>(null);
  readonly iconTone = input<OverlayIconTone>('accent');
  readonly maxWidth = input<string | null>(null);
  readonly showHeader = input(true);
  readonly showFooter = input(true);
  readonly padded = input(true);
  readonly customFooter = input(false);

  // Built-in form-actions inputs
  readonly cancelLabel = input('Cancel');
  readonly primaryLabel = input('Save');
  readonly loadingLabel = input('Saving…');
  readonly loading = input(false);
  readonly primaryDisabled = input(false);
  readonly primaryType = input<'button' | 'submit'>('button');
  readonly primaryColor = input<'primary' | 'warn'>('primary');
  readonly showCancel = input(true);
  readonly showPrimary = input(true);

  readonly cancelClick = output<void>();
  readonly primaryClick = output<void>();
}
