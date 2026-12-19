import { OverlayShellComponent } from '../shared/components/overlay-shell.component';

/**
 * Every bottom sheet delegates its frame and sticky Cancel/Save bar to
 * `OverlayShellComponent` (`mode="sheet"`). Because the bottom-sheet container
 * scrolls at `max-height: 80vh`, `.actions` must stay pinned to the bottom of
 * the shell with a solid surface fill, hairline separator, and full-bleed
 * negative horizontal margins.
 *
 * Testing the single shared shell guarantees all 6 sheets keep the behavior.
 */
describe('bottom sheet shell keeps its action row sticky', () => {
  interface StyledComponent {
    ɵcmp: { styles: string[] };
  }

  function actionsCss(def: StyledComponent): string | undefined {
    return def.ɵcmp.styles
      .join('\n')
      .replace(/\s+/g, ' ')
      .match(/\.actions[^{;]*\{[^}]*\}/)?.[0];
  }

  const shell = OverlayShellComponent as unknown as StyledComponent;

  it('pins the Cancel/Save row to the bottom of the sheet', () => {
    const css = actionsCss(shell);
    expect(css).withContext('OverlayShellComponent: .actions rule missing').toBeTruthy();
    expect(css).withContext('OverlayShellComponent: not sticky').toContain('position: sticky');
    expect(css).withContext('OverlayShellComponent: missing bottom: 0').toContain('bottom: 0');
  });

  it('fills the row so buttons stay legible over the scrolling form', () => {
    const css = actionsCss(shell) ?? '';
    expect(css)
      .withContext('OverlayShellComponent: no surface fill')
      .toContain('background: var(--app-surface)');
    expect(css)
      .withContext('OverlayShellComponent: no top hairline')
      .toContain('border-top: 1px solid var(--app-hairline)');
    expect(css).withContext('OverlayShellComponent: not full-bleed').toContain('-20px');
    expect(css).withContext('OverlayShellComponent: no stacking order').toContain('z-index: 1');
  });
});
