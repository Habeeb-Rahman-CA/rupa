import { Injectable, inject } from '@angular/core';
import { ComponentType } from '@angular/cdk/overlay';
import { MatDialog, MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import {
  MatBottomSheet,
  MatBottomSheetConfig,
  MatBottomSheetRef,
} from '@angular/material/bottom-sheet';
import { FormSheetComponent, FormSheetConfig } from '../../shared/components/form-sheet.component';

export const DIALOG_WIDTH = {
  SM: '420px',
  MD: '520px',
  LG: '620px',
} as const;

export type DialogSize = keyof typeof DIALOG_WIDTH;

export interface AppDialogConfig<D = unknown> extends MatDialogConfig<D> {
  size?: DialogSize;
}

function mergePanelClass(base: string, extra?: string | string[]): string | string[] {
  if (!extra) return base;
  const list = Array.isArray(extra) ? extra : [extra];
  return list.includes(base) ? list : [base, ...list];
}

/**
 * Central overlay launcher so every dialog and bottom sheet shares consistent
 * responsive widths and panel classes (and never reuses unrelated classes like
 * `'quick-add-sheet'`).
 */
@Injectable({ providedIn: 'root' })
export class OverlayService {
  private readonly dialog = inject(MatDialog);
  private readonly bottomSheet = inject(MatBottomSheet);

  openDialog<T, D = unknown, R = unknown>(
    component: ComponentType<T>,
    config?: AppDialogConfig<D>,
  ): MatDialogRef<T, R> {
    const { size = 'MD', panelClass, width, maxWidth, ...rest } = config ?? {};
    return this.dialog.open<T, D, R>(component, {
      width: width ?? DIALOG_WIDTH[size],
      maxWidth: maxWidth ?? '94vw',
      panelClass: mergePanelClass('app-dialog-panel', panelClass),
      ...rest,
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  openSheet<T, D = any, R = any>(
    component: ComponentType<T>,
    config?: MatBottomSheetConfig<D>,
  ): MatBottomSheetRef<T, R> {
    const { panelClass, ...rest } = config ?? {};
    return this.bottomSheet.open<T, D, R>(component, {
      panelClass: mergePanelClass('app-bottom-sheet', panelClass),
      ...rest,
    });
  }

  dismissSheet(): void {
    this.bottomSheet.dismiss();
  }

  openFormSheet(config: FormSheetConfig): MatBottomSheetRef<FormSheetComponent> {
    return this.openSheet(FormSheetComponent, { data: config });
  }
}
