/**
 * Curated 20-icon set for personal finance categories.
 *
 * Every icon name listed here must also be registered in
 * `src/app/shared/lucide-icons.ts`.
 */

export interface CategoryIconOption {
  readonly name: string;
  readonly label: string;
}

export const CATEGORY_ICONS: readonly CategoryIconOption[] = [
  // Food & Living
  { name: 'utensils-crossed', label: 'Food' },
  { name: 'coffee', label: 'Cafe' },
  { name: 'shopping-cart', label: 'Groceries' },
  { name: 'shopping-bag', label: 'Shopping' },
  { name: 'home', label: 'Home' },
  { name: 'receipt', label: 'Bills' },

  // Transport & Travel
  { name: 'fuel', label: 'Fuel' },
  { name: 'car', label: 'Transport' },
  { name: 'plane', label: 'Travel' },

  // Health & Lifestyle
  { name: 'stethoscope', label: 'Health' },
  { name: 'dumbbell', label: 'Fitness' },
  { name: 'heart', label: 'Personal' },
  { name: 'gift', label: 'Gifts' },
  { name: 'music', label: 'Music' },
  { name: 'tv', label: 'Streaming' },
  { name: 'book-open', label: 'Education' },

  // Work, Savings & General
  { name: 'briefcase', label: 'Work' },
  { name: 'piggy-bank', label: 'Savings' },
  { name: 'smartphone', label: 'Tech' },
  { name: 'wallet', label: 'General' },
];
