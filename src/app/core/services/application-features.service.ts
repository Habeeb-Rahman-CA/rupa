import { Injectable, inject, signal, computed } from '@angular/core';

import { SupabaseService } from './supabase.service';

export interface ApplicationFeature {
  feature_key: string;
  feature_name: string;
  description: string;
  is_enabled: boolean;
}

@Injectable({ providedIn: 'root' })
export class ApplicationFeaturesService {
  private readonly supabase = inject(SupabaseService);

  /** Cached feature list loaded once from the database. */
  readonly features = signal<ApplicationFeature[]>([]);
  /** True once feature configuration has finished loading (success or failure). */
  readonly featuresLoaded = signal(false);

  /** In-flight load promise so concurrent callers share a single fetch. */
  private loadPromise: Promise<void> | null = null;

  /** Fetch all application features from the database (latest values). */
  async getFeatures(): Promise<ApplicationFeature[]> {
    const { data, error } = await this.supabase.client
      .from('application_features')
      .select('feature_key, feature_name, description, is_enabled')
      .order('feature_key');

    if (error) throw error;
    return (data ?? []) as ApplicationFeature[];
  }

  /**
   * Load feature configuration once and cache it. Concurrent callers share the
   * same in-flight fetch so the database is hit only a single time.
   */
  async loadFeatures(): Promise<void> {
    if (this.loadPromise) {
      await this.loadPromise;
      return;
    }

    this.loadPromise = (async () => {
      try {
        const features = await this.getFeatures();
        this.features.set(features);
      } catch (err: unknown) {
        // eslint-disable-next-line no-console
        console.error('Failed to load application features', err);
        // Fail-safe: treat as disabled rather than leaving the app in a
        // perpetually-loading state.
        this.features.set([]);
      } finally {
        this.featuresLoaded.set(true);
        this.loadPromise = null;
      }
    })();

    await this.loadPromise;
  }

  /** True when at least one feature is enabled. */
  async anyEnabled(): Promise<boolean> {
    const features = await this.getFeatures();
    return features.some((f) => f.is_enabled);
  }

  /** True when the given feature_key is enabled. */
  async isEnabled(featureKey: string): Promise<boolean> {
    const { data, error } = await this.supabase.client
      .from('application_features')
      .select('is_enabled')
      .eq('feature_key', featureKey)
      .maybeSingle();

    if (error) throw error;
    return Boolean(data?.is_enabled);
  }

  /** Synchronously read a feature's enabled state from the cached config.
   * Returns false until `loadFeatures()` has completed. Callers must gate on
   * `featuresLoaded()` before evaluating availability to avoid flicker. */
  isEnabledCached(featureKey: string): boolean {
    return this.features().some((f) => f.feature_key === featureKey && f.is_enabled);
  }
}
