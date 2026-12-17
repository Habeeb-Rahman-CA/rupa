import { Injectable, inject } from '@angular/core';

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

  /** Fetch all application features from the database (latest values). */
  async getFeatures(): Promise<ApplicationFeature[]> {
    const { data, error } = await this.supabase.client
      .from('application_features')
      .select('feature_key, feature_name, description, is_enabled')
      .order('feature_key');

    if (error) throw error;
    return (data ?? []) as ApplicationFeature[];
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
}
