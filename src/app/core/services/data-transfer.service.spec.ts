import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { DataTransferService, IMPORT_CONFIRM } from './data-transfer.service';
import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';

describe('DataTransferService', () => {
  let service: DataTransferService;
  let mockRpc: jasmine.Spy;

  beforeEach(() => {
    mockRpc = jasmine.createSpy('rpc').and.resolveTo({ data: null, error: null });

    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client: { rpc: mockRpc } } },
        {
          provide: AuthService,
          useValue: { user: signal({ id: 'u1', email: 'user@example.com' }) },
        },
      ],
    });

    service = TestBed.inject(DataTransferService);
  });

  // ------------------------------------------------------------ accountHasData

  it('calls user_data_counts RPC and returns false when empty', async () => {
    mockRpc.and.resolveTo({ data: { categories: 0, transactions: 0 }, error: null });
    const result = await service.accountHasData();
    expect(result).toBeFalse();
    expect(mockRpc).toHaveBeenCalledWith('user_data_counts');
  });

  it('calls user_data_counts RPC and returns true when data exists', async () => {
    mockRpc.and.resolveTo({ data: { categories: 3, transactions: 10 }, error: null });
    const result = await service.accountHasData();
    expect(result).toBeTrue();
    expect(mockRpc).toHaveBeenCalledWith('user_data_counts');
  });

  it('throws when user_data_counts RPC fails', async () => {
    mockRpc.and.resolveTo({ data: null, error: { message: 'boom' } });
    await expectAsync(service.accountHasData()).toBeRejectedWithError('boom');
  });

  // ------------------------------------------------------------ exportXlsx

  it('calls export_user_data RPC on exportXlsx', async () => {
    mockRpc.and.resolveTo({
      data: { categories: [], people: [], meta: {} },
      error: null,
    });
    await expectAsync(service.exportXlsx([])).toBeResolved();
    expect(mockRpc).toHaveBeenCalledWith('export_user_data');
  });

  it('throws when export_user_data RPC fails', async () => {
    mockRpc.and.resolveTo({ data: null, error: { message: 'export failed' } });
    await expectAsync(service.exportXlsx([])).toBeRejectedWithError('export failed');
  });

  // ------------------------------------------------------------ importXlsx round-trip

  it('imports a valid workbook and calls import_user_data RPC', async () => {
    const XLSX = await import('xlsx');

    // Build a minimal workbook: Meta sheet + categories sheet
    const workbook = XLSX.utils.book_new();

    const metaWs = XLSX.utils.json_to_sheet([{
      schema_version: 1,
      exported_at: '2024-01-15T10:30:00.000Z',
      app_version: '1.2.5',
      savings_category_ids: [],
    }]);
    XLSX.utils.book_append_sheet(workbook, metaWs, 'Meta');

    const catWs = XLSX.utils.json_to_sheet([
      { id: 'cat-1', name: 'Food', kind: 'expense', created_at: '2024-01-15T10:30:00.000Z' },
      { id: 'cat-2', name: 'Salary', kind: 'income', created_at: '2024-01-15T10:30:00.000Z' },
    ]);
    XLSX.utils.book_append_sheet(workbook, catWs, 'categories');

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const file = new File([blob], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    mockRpc.and.resolveTo({
      data: { imported: { categories: 2 } },
      error: null,
    });

    const counts = await service.importXlsx(file);

    expect(mockRpc).toHaveBeenCalledWith('import_user_data', {
      p_confirm: IMPORT_CONFIRM,
      p_payload: jasmine.objectContaining({
        meta: jasmine.arrayContaining([
          jasmine.objectContaining({ schema_version: 1 }),
        ]),
        categories: jasmine.arrayContaining([
          jasmine.objectContaining({ id: 'cat-1', name: 'Food' }),
        ]),
      }),
    });
    expect(counts).toEqual({ categories: 2 });
  });

  it('throws when workbook has no Meta sheet', async () => {
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet([{ id: 'cat-1', name: 'Food' }]);
    XLSX.utils.book_append_sheet(workbook, ws, 'categories');

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const file = new File([blob], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    await expectAsync(service.importXlsx(file)).toBeRejectedWithError(
      /no Meta sheet/,
    );
    expect(mockRpc).not.toHaveBeenCalledWith('import_user_data', jasmine.anything());
  });

  it('throws when schema version is unsupported', async () => {
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();

    const metaWs = XLSX.utils.json_to_sheet([{ schema_version: 99 }]);
    XLSX.utils.book_append_sheet(workbook, metaWs, 'Meta');

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const file = new File([blob], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    await expectAsync(service.importXlsx(file)).toBeRejectedWithError(
      /Unsupported export file/,
    );
  });

  it('throws when import_user_data RPC fails', async () => {
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    const metaWs = XLSX.utils.json_to_sheet([{ schema_version: 1 }]);
    XLSX.utils.book_append_sheet(workbook, metaWs, 'Meta');

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const file = new File([blob], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    mockRpc.and.resolveTo({ data: null, error: { message: 'import failed' } });
    await expectAsync(service.importXlsx(file)).toBeRejectedWithError('import failed');
  });

  // ------------------------------------------------------------ reloadAfterImport

  it('schedules a full window reload', async () => {
    const reloadSpy = spyOn(window, 'setTimeout').and.stub();
    service.reloadAfterImport();
    expect(reloadSpy).toHaveBeenCalledWith(jasmine.any(Function), 1400);
  });
});
