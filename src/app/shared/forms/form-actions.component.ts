import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ButtonComponent } from '../ui/button.component';

/**
 * Shared Cancel + Primary action pair for dialogs, bottom sheets, and forms.
 * Built on `ButtonComponent` so busy states (`disabled` + `aria-busy` + label
 * swap) stay consistent everywhere.
 */
@Component({
  selector: 'app-form-actions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, ButtonComponent],
  template: `
    <ng-content />
    @if (showCancel()) {
      <app-button
        variant="ghost"
        type="button"
        [disabled]="loading()"
        (click)="!loading() && cancelClick.emit()"
      >
        {{ cancelLabel() }}
      </app-button>
    }
    @if (showPrimary()) {
      @if (primaryColor() === 'warn') {
        <button
          mat-flat-button
          color="warn"
          class="save-btn"
          [type]="primaryType()"
          [disabled]="primaryDisabled() || loading()"
          [attr.aria-busy]="loading() ? 'true' : null"
          (click)="primaryClick.emit()"
        >
          {{ loading() ? loadingLabel() : primaryLabel() }}
        </button>
      } @else {
        <app-button
          variant="primary"
          [type]="primaryType()"
          [disabled]="primaryDisabled()"
          [loading]="loading()"
          [loadingLabel]="loadingLabel()"
          (click)="!primaryDisabled() && !loading() && primaryClick.emit()"
        >
          {{ primaryLabel() }}
        </app-button>
      }
    }
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
      }
      :host ::ng-deep button {
        border-radius: 999px;
      }
    `,
  ],
})
export class FormActionsComponent {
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
