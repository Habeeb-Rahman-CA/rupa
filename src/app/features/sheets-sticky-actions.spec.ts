import { QuickAddSheetComponent } from './transactions/quick-add-sheet.component';
import { SetOpeningBalanceSheetComponent } from './dashboard/set-opening-balance-sheet.component';
import { AddDebtSheetComponent } from './debts/add-debt-sheet.component';
import { TransferSheetComponent } from './transfers/transfer-sheet.component';
import { WalletTransactionSheetComponent } from './wallets/wallet-transaction-sheet.component';
import { RecordMoneyHeldSheetComponent } from './money-held/record-money-held-sheet.component';

/**
 * Every bottom sheet offers Cancel/Save from an `.actions` row at the end of
 * a form that can outgrow the sheet (the container scrolls at max-height
 * 80vh). Each row must therefore pin to the bottom of the sheet so the
 * buttons never scroll out of reach — see quick-add-sheet, where the pattern
 * was first applied.
 *
 * This walks the compiled component styles (the same source of truth the
 * renderer uses) so a sheet that drops or regresses the sticky bar fails here
 * instead of on a device.
 */
describe('bottom sheets keep their action row sticky', () => {
  /** A component class carrying its compiled Ivy definition. */
  interface StyledComponent {
    ɵcmp: { styles: string[] };
  }

  const sheets: Array<[string, StyledComponent]> = [
    ['QuickAddSheetComponent', QuickAddSheetComponent as unknown as StyledComponent],
    [
      'SetOpeningBalanceSheetComponent',
      SetOpeningBalanceSheetComponent as unknown as StyledComponent,
    ],
    ['AddDebtSheetComponent', AddDebtSheetComponent as unknown as StyledComponent],
    ['TransferSheetComponent', TransferSheetComponent as unknown as StyledComponent],
    [
      'WalletTransactionSheetComponent',
      WalletTransactionSheetComponent as unknown as StyledComponent,
    ],
    ['RecordMoneyHeldSheetComponent', RecordMoneyHeldSheetComponent as unknown as StyledComponent],
  ];

  /** The main `.actions { … }` block (not the `.actions button { … }` one). */
  function actionsCss(def: StyledComponent): string | undefined {
    return def.ɵcmp.styles
      .join('\n')
      .replace(/\s+/g, ' ')
      .match(/\.actions[^{;]*\{[^}]*\}/)?.[0];
  }

  it('pins the Cancel/Save row to the bottom of the sheet', () => {
    expect(sheets.length).toBe(6);

    for (const [name, def] of sheets) {
      const css = actionsCss(def);
      expect(css).withContext(`${name}: .actions rule missing`).toBeTruthy();
      expect(css).withContext(`${name}: not sticky`).toContain('position: sticky');
      expect(css).withContext(`${name}: missing bottom: 0`).toContain('bottom: 0');
    }
  });

  it('fills the row so buttons stay legible over the scrolling form', () => {
    for (const [name, def] of sheets) {
      const css = actionsCss(def) ?? '';
      expect(css)
        .withContext(`${name}: no surface fill`)
        .toContain('background: var(--app-surface)');
      expect(css)
        .withContext(`${name}: no top hairline`)
        .toContain('border-top: 1px solid var(--app-hairline)');
      // Full-bleed: the sheet's 20px side padding is pulled back so the bar
      // spans the full sheet width.
      expect(css).withContext(`${name}: not full-bleed`).toContain('-20px');
      // Above the form content while it scrolls underneath.
      expect(css).withContext(`${name}: no stacking order`).toContain('z-index: 1');
    }
  });
});
