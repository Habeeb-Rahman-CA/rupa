import { AVATAR_PALETTE, ColorShade } from '@core/config/palettes';

export { AVATAR_PALETTE };
export type AvatarPaletteOption = ColorShade;

const GRADIENT_BY_HEX = new Map(AVATAR_PALETTE.map((p) => [p.id.toLowerCase(), p.gradient]));

/**
 * Resolves a stored hex colour into its curated minimalist gradient when it
 * belongs to `AVATAR_PALETTE`, or returns the raw colour for legacy hex values.
 */
export function resolveAvatarBackground(color: string | null | undefined): string {
  const trimmed = (color || '').trim();
  if (!trimmed) return '';
  return GRADIENT_BY_HEX.get(trimmed.toLowerCase()) ?? trimmed;
}

/**
 * Generates a deterministic avatar hex ID based on string input (e.g. person name).
 */
export function getAvatarColor(name: string): string {
  if (!name) return AVATAR_PALETTE[0].id;
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) & 0xffffffff;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length].id;
}

/**
 * Extracts 1 or 2 initial uppercase letters from a name.
 */
export function getInitial(name: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length > 1) {
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }
  return trimmed.charAt(0).toUpperCase();
}
