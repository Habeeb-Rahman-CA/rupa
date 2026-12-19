import { Injectable, effect, inject, signal } from '@angular/core';
import {
  Category,
  CategoryKind,
  isSavingsCategory,
  markAsSavingsCategory,
} from '@core/models/domain.models';
import { MAX_CATEGORY_NAME_LENGTH } from '@shared/utils/category-utils';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';

const DEFAULT_CATEGORIES: Array<{ name: string; kind: CategoryKind }> = [
  { name: 'Salary', kind: 'income' },
  { name: 'PF', kind: 'income' },
  { name: 'Food', kind: 'expense' },
  { name: 'Rent', kind: 'expense' },
  { name: 'Fuel', kind: 'expense' },
  { name: 'Groceries', kind: 'expense' },
  { name: 'Bills', kind: 'expense' },
  { name: 'Emergency Fund', kind: 'savings' },
  { name: 'Mutual Funds', kind: 'savings' },
  { name: 'Gold & FDs', kind: 'savings' },
  { name: 'General Savings', kind: 'savings' },
];

@Injectable({ providedIn: 'root' })
export class CategoriesService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  private readonly _categories = signal<Category[]>([]);
  private readonly _isLoading = signal(false);

  readonly categories = this._categories.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();

  /** Clear all sensitive in-memory data when the app locks. Reload via `load()`. */
  clear(): void {
    this._categories.set([]);
  }

  constructor() {
    this.auth.registerOnSignOut(() => this.clear());
    // Load whenever the user changes (login/logout).
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.load();
      } else {
        this._categories.set([]);
      }
    });
  }

  private loadPromise: Promise<void> | null = null;

  async load(): Promise<void> {
    if (!this.auth.isAuthenticated()) {
      this._categories.set([]);
      return;
    }
    if (this.loadPromise) return this.loadPromise;

    this._isLoading.set(true);
    this.loadPromise = (async () => {
      try {
        let rows: Category[] | null = null;
        let { data, error } = await this.supabase.client
          .from('categories')
          .select('id, owner_id, name, kind, icon, created_at')
          .order('kind', { ascending: true })
          .order('name', { ascending: true });

        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
          const fallback = await this.supabase.client
            .from('categories')
            .select('id, owner_id, name, kind, created_at')
            .order('kind', { ascending: true })
            .order('name', { ascending: true });
          rows = fallback.data as Category[] | null;
          error = fallback.error;
        } else {
          rows = data as Category[] | null;
        }

        if (error) {
          console.error('Failed to load categories', error);
          return;
        }
        const categories = (rows ?? []).map((c) => {
          if (isSavingsCategory(c, this.requireUserId())) {
            return { ...c, kind: 'savings' as const };
          }
          return c;
        });
        this._categories.set(categories);
      } finally {
        this._isLoading.set(false);
        this.loadPromise = null;
      }
    })();

    return this.loadPromise;
  }

  async create(name: string, kind: CategoryKind, icon?: string | null): Promise<Category | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    if (trimmed.length > MAX_CATEGORY_NAME_LENGTH) {
      throw new Error(`Category name must be ${MAX_CATEGORY_NAME_LENGTH} characters or less.`);
    }

    const ownerId = this.requireUserId();
    const cleanIcon = icon?.trim() || null;

    const payload: Record<string, unknown> = { owner_id: ownerId, name: trimmed, kind };
    if (cleanIcon) payload['icon'] = cleanIcon;

    let result = await this.supabase.client.from('categories').insert(payload).select().single();

    if (result.error && (result.error.code === '42703' || result.error.code === 'PGRST204')) {
      delete payload['icon'];
      result = await this.supabase.client.from('categories').insert(payload).select().single();
    }

    if (result.error?.code === '23514') {
      // Fallback if DB check constraint on Supabase cloud hasn't been
      // updated yet — store the row as 'expense'; the domain model is
      // corrected to the requested kind below. Only a check-constraint
      // rejection may fall back: a duplicate or any other failure must
      // never silently create a wrong-kind row.
      result = await this.supabase.client
        .from('categories')
        .insert({ ...payload, kind: 'expense' })
        .select()
        .single();
    }

    if (result.error) {
      if (isDuplicateViolation(result.error)) {
        // The same owner + name + kind already exists — say so instead of
        // falling back to a wrong-kind row or surfacing a raw SQL error.
        throw new Error('Category already exists.');
      }
      console.error('Failed to create category', result.error);
      throw result.error;
    }

    const created = {
      ...(result.data as Category),
      kind, // Enforce domain model consistency for savings categories
    };

    if (kind === 'savings') {
      markAsSavingsCategory(created.id, ownerId);
    }
    this._categories.update((list) => [...list, created]);
    return created;
  }

  async updateIcon(id: string, icon: string | null): Promise<void> {
    const cleanIcon = icon?.trim() || null;
    const { error } = await this.supabase.client
      .from('categories')
      .update({ icon: cleanIcon })
      .eq('id', id);
    if (error) {
      console.error('Failed to update category icon', error);
      throw error;
    }
    this._categories.update((list) =>
      list.map((c) => (c.id === id ? { ...c, icon: cleanIcon } : c)),
    );
  }

  async delete(id: string): Promise<void> {
    const currentList = this._categories();
    const index = currentList.findIndex((c) => c.id === id);
    if (index === -1) return;
    const category = currentList[index];

    // Refuse to delete a category that is still referenced by transactions
    // or budgets, otherwise those rows get silently reclassified (category_id
    // → NULL) and budget semantics change. Block first, let the caller decide.
    const { data: usedByTx, error: txErr } = await this.supabase.client
      .from('transactions')
      .select('id')
      .eq('category_id', id);
    if (txErr) {
      console.error('Failed to check transaction references for category', txErr);
      throw txErr;
    }
    const txCount = usedByTx?.length ?? 0;
    if (txCount > 0) {
      throw new Error(
        `Cannot delete “${category.name}”: it is used by ${txCount} transaction${txCount === 1 ? '' : 's'}. Move those transactions to another category first.`,
      );
    }

    const { data: usedByBudget, error: budgetErr } = await this.supabase.client
      .from('budgets')
      .select('id')
      .eq('category_id', id);
    if (budgetErr) {
      console.error('Failed to check budget references for category', budgetErr);
      throw budgetErr;
    }
    const budgetCount = usedByBudget?.length ?? 0;
    if (budgetCount > 0) {
      throw new Error(
        `Cannot delete “${category.name}”: ${budgetCount} budget${budgetCount === 1 ? '' : 's'} still use this category. Change those budgets to another category first.`,
      );
    }

    // 1. Optimistic removal for instant UI feedback
    this._categories.update((list) => list.filter((c) => c.id !== id));

    const { error } = await this.supabase.client.from('categories').delete().eq('id', id);
    if (error) {
      console.error('Failed to delete category', error);
      // Revert on failure at the exact original index to preserve list order
      this._categories.update((list) => {
        if (list.some((c) => c.id === id)) return list;
        const restored = [...list];
        const insertAt = Math.min(index, restored.length);
        restored.splice(insertAt, 0, category);
        return restored;
      });
      throw error;
    }
  }

  async seedDefaults(): Promise<void> {
    const existing = this._categories();
    const missing = DEFAULT_CATEGORIES.filter(
      (d) => !existing.some((c) => c.name.toLowerCase() === d.name.toLowerCase()),
    );
    if (missing.length === 0) return;

    for (const item of missing) {
      try {
        await this.create(item.name, item.kind);
      } catch (err) {
        console.error(`Could not seed category ${item.name}`, err);
      }
    }
  }

  private requireUserId(): string {
    const id = this.auth.user()?.id;
    if (!id) throw new Error('Not signed in.');
    return id;
  }
}

/** PostgreSQL unique-violation code (mirrors interest.service). */
function isDuplicateViolation(error: { code?: string }): boolean {
  return error.code === '23505';
}
