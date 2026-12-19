import { Injectable, inject } from '@angular/core';

import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';
import { APP_VERSION } from '@core/app-version';
import { Category, isSavingsCategory } from '@core/models/domain.models';
import { getErrorMessage } from '@shared/utils/error-utils';

export type DataSheet =
  | 'categories'
  | 'people'
  | 'bank_accounts'
  | 'wallets'
  | 'transactions'
  | 'transfers'
  | 'wallet_transactions'
  | 'debts'
  | 'debt_payments'
  | 'money_held_people'
  | 'money_held_transactions'
  | 'subscriptions'
  | 'subscription_price_changes'
  | 'subscription_renewals'
  | 'subscription_payments'
  | 'interest_entries'
  | 'interest_disposals'
  | 'budgets'
  | 'push_preferences'
  | 'Meta';

export const DATA_SHEETS: readonly DataSheet[] = [
  'categories',
  'people',
  'bank_accounts',
  'wallets',
  'transactions',
  'transfers',
  'wallet_transactions',
  'debts',
  'debt_payments',
  'money_held_people',
  'money_held_transactions',
  'subscriptions',
  'subscription_price_changes',
  'subscription_renewals',
  'subscription_payments',
  'interest_entries',
  'interest_disposals',
  'budgets',
  'push_preferences',
];

export const META_SHEET = 'Meta';

export const IMPORT_CONFIRM = 'yes_i_understand_this_replaces_all_my_data';

export interface ImportCounts {
  [table: string]: number;
}

function cleanRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value instanceof Date) {
      out[key] = value.toISOString();
    } else if (value === undefined) {
      out[key] = null;
    } else {
      out[key] = value;
    }
  }
  return out;
}

@Injectable({ providedIn: 'root' })
export class DataTransferService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  /** Export every user-owned table to a single .xlsx workbook and download it. */
  async exportXlsx(categories: readonly Category[]): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) throw new Error('Not signed in.');

    const { data, error } = await this.supabase.client.rpc('export_user_data');
    if (error) throw new Error(getErrorMessage(error, 'Could not export your data.'));
    const payload = data as unknown as Record<string, unknown>;

    const savingsIds = categories
      .filter((c): c is Category => typeof c === 'object' && c !== null && 'id' in c)
      .filter((c) => isSavingsCategory(c, uid))
      .map((c) => c.id);

    const meta = {
      schema_version: 1,
      exported_at: new Date().toISOString(),
      app_version: APP_VERSION,
      savings_category_ids: savingsIds,
    };

    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();

    for (const sheet of DATA_SHEETS) {
      const rows = sheet === META_SHEET ? [meta] : ((payload[sheet] as unknown[]) ?? []);
      const ws = rows.length > 0 ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([]);
      XLSX.utils.book_append_sheet(workbook, ws, sheet);
    }

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array', cellStyles: false });
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rupa-data-export-${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /** Import an .xlsx workbook: read sheets → JSONB → import_user_data RPC. Returns per-table counts. */
  async importXlsx(file: File): Promise<ImportCounts> {
    const XLSX = await import('xlsx');
    const arrayBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: 'array', cellStyles: false });

    const payload: Record<string, unknown> = {};
    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(ws) as Record<string, unknown>[];
      // The workbook sheet is 'Meta' but the RPC payload key is 'meta'.
      payload[sheetName === META_SHEET ? 'meta' : sheetName] = rows.map(cleanRow);
    }

    const metaRows = payload['meta'] as unknown[] | undefined;
    const meta = metaRows?.[0] as Record<string, unknown> | undefined;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
      throw new Error('This file has no Meta sheet, so it was not exported by Rupa.');
    }
    if (String(meta['schema_version']) !== '1') {
      throw new Error('Unsupported export file. Export again from the latest app version.');
    }

    const { data, error } = await this.supabase.client.rpc('import_user_data', {
      p_payload: payload,
      p_confirm: IMPORT_CONFIRM,
    });
    if (error) throw new Error(getErrorMessage(error, 'Could not import your data.'));

    return ((data as unknown as { imported: ImportCounts }).imported ?? {}) as ImportCounts;
  }

  /** Probe whether the signed-in account already has data (for the import warning). */
  async accountHasData(): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('user_data_counts');
    if (error) throw new Error(getErrorMessage(error, 'Could not check account data.'));
    const counts = data as unknown as Record<string, number>;
    return Object.values(counts).some((n) => n > 0);
  }

  /** Full reload so every service, cache and signal starts clean after import. */
  reloadAfterImport(): void {
    setTimeout(() => window.location.reload(), 1400);
  }
}
