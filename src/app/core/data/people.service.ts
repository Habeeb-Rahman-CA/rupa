import { Injectable, effect, inject, signal } from '@angular/core';
import { Person } from '@core/models/domain.models';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';

@Injectable({ providedIn: 'root' })
export class PeopleService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  private readonly _people = signal<Person[]>([]);
  private readonly _isLoading = signal(false);

  readonly people = this._people.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();

  /** Clear all sensitive in-memory data when the app locks. Reload via `load()`. */
  clear(): void {
    this._people.set([]);
  }

  constructor() {
    this.auth.registerOnSignOut(() => this.clear());
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.load();
      } else {
        this._people.set([]);
      }
    });
  }

  private loadPromise: Promise<void> | null = null;

  async load(): Promise<void> {
    if (!this.auth.isAuthenticated()) {
      this._people.set([]);
      return;
    }
    if (this.loadPromise) return this.loadPromise;

    this._isLoading.set(true);
    this.loadPromise = (async () => {
      try {
        const { data, error } = await this.supabase.client
          .from('people')
          .select('id, owner_id, name, phone, notes, created_at')
          .order('name', { ascending: true });

        if (error) {
          console.error('Failed to load people', error);
          return;
        }
        this._people.set((data ?? []) as Person[]);
      } finally {
        this._isLoading.set(false);
        this.loadPromise = null;
      }
    })();

    return this.loadPromise;
  }

  async create(name: string, phone?: string | null, notes?: string | null): Promise<Person> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name is required.');
    if (trimmed.length > 100) throw new Error('Name must be 100 characters or less.');

    const normalizedPhone = phone?.trim() || null;
    if (normalizedPhone && !/^\+[1-9]\d{1,14}$/.test(normalizedPhone)) {
      throw new Error('Phone must be in E.164 format (e.g. +14155552671).');
    }

    const ownerId = this.requireUserId();

    // Block duplicates: a person with the same name already exists for this owner.
    const existing = this._people().find((p) => p.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      throw new Error(`A person named "${trimmed}" already exists.`);
    }

    const { data, error } = await this.supabase.client
      .from('people')
      .insert({
        owner_id: ownerId,
        name: trimmed,
        phone: normalizedPhone,
        notes: notes?.trim() || null,
      })
      .select()
      .single();
    if (error) {
      console.error('Failed to create person', error);
      throw error;
    }
    const created = data as Person;
    this._people.update((list) => [...list, created].sort(byName));
    return created;
  }

  async delete(id: string): Promise<void> {
    const person = this._people().find((p) => p.id === id);
    if (!person) return;

    const ownerId = this.requireUserId();

    // Block deletion if any debts or money-held records reference this person.
    const [debtsResult, moneyHeldResult] = await Promise.all([
      this.supabase.client
        .from('debts')
        .select('id')
        .eq('owner_id', ownerId)
        .eq('person_id', id)
        .limit(1),
      this.supabase.client
        .from('money_held_people')
        .select('id')
        .eq('owner_id', ownerId)
        .eq('person_id', id)
        .limit(1),
    ]);
    if (debtsResult.error) throw debtsResult.error;
    if (moneyHeldResult.error) throw moneyHeldResult.error;
    if ((debtsResult.data ?? []).length > 0 || (moneyHeldResult.data ?? []).length > 0) {
      throw new Error('Cannot delete this person — they have linked debts or money-held records.');
    }

    // 1. Optimistic removal for instant UI feedback
    this._people.update((list) => list.filter((p) => p.id !== id));

    const { error } = await this.supabase.client.from('people').delete().eq('id', id);
    if (error) {
      console.error('Failed to delete person', error);
      // Revert on failure
      this._people.update((list) => [...list, person]);
      throw error;
    }
  }

  private requireUserId(): string {
    const id = this.auth.user()?.id;
    if (!id) throw new Error('Not signed in.');
    return id;
  }
}

function byName(a: Person, b: Person): number {
  return a.name.localeCompare(b.name);
}
