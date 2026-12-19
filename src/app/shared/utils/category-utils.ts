import { CATEGORY_PALETTE, ColorShade } from '@core/config/palettes';

export { CATEGORY_PALETTE };
export type CategoryShade = ColorShade;

function categoryShade(name: string): ColorShade {
  if (!name) return CATEGORY_PALETTE[1];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) & 0xffffffff;
  }
  return CATEGORY_PALETTE[Math.abs(hash) % CATEGORY_PALETTE.length];
}

/** Default icon used when a category has no custom icon selected. */
export const DEFAULT_CATEGORY_ICON = 'wallet';

/**
 * Returns the category's chosen Lucide icon, or the General default (`wallet`)
 * when no icon has been selected.
 */
export function getCategoryIcon(_name: string, customIcon?: string | null): string {
  return customIcon?.trim() || DEFAULT_CATEGORY_ICON;
}

/**
 * Generates a deterministic hex palette color for categories (for charts & soft tints).
 */
export function getCategoryColor(name: string): string {
  return categoryShade(name).id;
}

/**
 * Resolves a category name to its dedicated minimalist gradient tile background.
 */
export function getCategoryTileBackground(name: string): string {
  return categoryShade(name).gradient;
}

export const iconFor = getCategoryIcon;
export const colorFor = getCategoryColor;
export const tileColor = getCategoryTileBackground;

/**
 * Maximum category name length enforced across all creation paths (Quick Add,
 * voice parser, bill scanner, etc.). Kept in sync with the DB check constraint.
 */
export const MAX_CATEGORY_NAME_LENGTH = 40;

/**
 * Name of the system category that wallet spending is recorded under.
 * The wallet spend sheet shows it as pre-selected, so the service resolves
 * (and creates on first use) its real id before saving.
 */
export const WALLET_SPENDING_CATEGORY_NAME = 'Wallet spending';

/**
 * Resolves an AI/speech-suggested category label to the canonical name of one
 * of the user's categories. Matching mirrors the bill scanner's category
 * mapping: an exact case-insensitive comparison first, then a whole-word
 * comparison (with light plural folding) so "food" finds "Food & Dining" and
 * "dining out" finds "Dining", while short keys like "in" never latch onto
 * unrelated names ("Dining"). Returns null when nothing matches.
 */
export function matchCategoryName(
  suggested: string | null | undefined,
  categories: ReadonlyArray<{ name: string }>,
): string | null {
  const name = (suggested ?? '').trim();
  if (!name) return null;
  const key = name.toLowerCase();

  const exact = categories.find((c) => c.name.toLowerCase() === key);
  if (exact) return exact.name;

  const words = (value: string): string[] =>
    value
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map((w) => {
        if (/^[a-z]{6,}ies$/.test(w)) return `${w.slice(0, -3)}y`;
        if (w.length >= 5 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
        return w;
      });

  const said = words(name);
  if (said.length === 0) return null;

  const partial = categories.find((c) => {
    const own = words(c.name);
    if (own.length === 0) return false;
    return own.some((w) => said.includes(w)) || said.some((w) => own.includes(w));
  });
  return partial ? partial.name : null;
}

export function isWalletSpendingCategory(category: { name: string } | null | undefined): boolean {
  return (
    (category?.name ?? '').trim().toLowerCase() === WALLET_SPENDING_CATEGORY_NAME.toLowerCase()
  );
}
