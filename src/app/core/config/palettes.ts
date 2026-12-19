/**
 * Central color palettes for avatars and categories.
 *
 * Add, remove, or tune shades here — both `avatar-utils.ts` and
 * `category-utils.ts` read directly from this file.
 */

export interface ColorShade {
  /** Clean 6-digit hex ID (used for storage, validation, charts & soft tints). */
  readonly id: string;
  readonly name: string;
  /** Rendered minimalist 135deg gradient for solid tiles & avatar circles. */
  readonly gradient: string;
}

/**
 * Curated minimalist editorial shades for user & contact avatars.
 */
export const AVATAR_PALETTE: readonly ColorShade[] = [
  { id: '#18181b', name: 'Obsidian', gradient: 'linear-gradient(135deg, #27272a, #09090b)' },
  { id: '#475569', name: 'Graphite', gradient: 'linear-gradient(135deg, #64748b, #334155)' },
  { id: '#57534e', name: 'Sandstone', gradient: 'linear-gradient(135deg, #78716c, #44403c)' },
  { id: '#2563eb', name: 'Cobalt', gradient: 'linear-gradient(135deg, #3b82f6, #1d4ed8)' },
  { id: '#4f46e5', name: 'Indigo', gradient: 'linear-gradient(135deg, #6366f1, #4338ca)' },
  { id: '#0891b2', name: 'Ocean', gradient: 'linear-gradient(135deg, #06b6d4, #0e7490)' },
  { id: '#059669', name: 'Sage', gradient: 'linear-gradient(135deg, #10b981, #047857)' },
  { id: '#7e22ce', name: 'Plum', gradient: 'linear-gradient(135deg, #a855f7, #6b21a8)' },
  { id: '#be123c', name: 'Rosewood', gradient: 'linear-gradient(135deg, #f43f5e, #9f1239)' },
  { id: '#b45309', name: 'Amber', gradient: 'linear-gradient(135deg, #d97706, #92400e)' },
];

/**
 * Dedicated 20-shade minimalist editorial palette for categories.
 */
export const CATEGORY_PALETTE: readonly ColorShade[] = [
  { id: '#18181b', name: 'Obsidian', gradient: 'linear-gradient(135deg, #27272a, #09090b)' },
  { id: '#475569', name: 'Graphite', gradient: 'linear-gradient(135deg, #64748b, #334155)' },
  { id: '#57534e', name: 'Sandstone', gradient: 'linear-gradient(135deg, #78716c, #44403c)' },
  { id: '#2563eb', name: 'Cobalt', gradient: 'linear-gradient(135deg, #3b82f6, #1d4ed8)' },
  { id: '#0284c7', name: 'Sapphire', gradient: 'linear-gradient(135deg, #38bdf8, #0369a1)' },
  { id: '#4f46e5', name: 'Indigo', gradient: 'linear-gradient(135deg, #6366f1, #3730a3)' },
  { id: '#6d28d9', name: 'Violet', gradient: 'linear-gradient(135deg, #8b5cf6, #5b21b6)' },
  { id: '#7e22ce', name: 'Plum', gradient: 'linear-gradient(135deg, #a855f7, #6b21a8)' },
  { id: '#a21caf', name: 'Orchid', gradient: 'linear-gradient(135deg, #d946ef, #86198f)' },
  { id: '#be185d', name: 'Berry', gradient: 'linear-gradient(135deg, #ec4899, #9d174d)' },
  { id: '#be123c', name: 'Rosewood', gradient: 'linear-gradient(135deg, #f43f5e, #9f1239)' },
  { id: '#b91c1c', name: 'Crimson', gradient: 'linear-gradient(135deg, #ef4444, #991b1b)' },
  { id: '#c2410c', name: 'Terracotta', gradient: 'linear-gradient(135deg, #f97316, #9a3412)' },
  { id: '#b45309', name: 'Amber', gradient: 'linear-gradient(135deg, #f59e0b, #92400e)' },
  { id: '#a16207', name: 'Bronze', gradient: 'linear-gradient(135deg, #eab308, #854d0e)' },
  { id: '#4d7c0f', name: 'Olive', gradient: 'linear-gradient(135deg, #84cc16, #3f6212)' },
  { id: '#15803d', name: 'Pine', gradient: 'linear-gradient(135deg, #22c55e, #166534)' },
  { id: '#059669', name: 'Sage', gradient: 'linear-gradient(135deg, #10b981, #047857)' },
  { id: '#0f766e', name: 'Teal', gradient: 'linear-gradient(135deg, #14b8a6, #115e59)' },
  { id: '#0891b2', name: 'Ocean', gradient: 'linear-gradient(135deg, #06b6d4, #0e7490)' },
];
