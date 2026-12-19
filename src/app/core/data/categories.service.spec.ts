import { TestBed } from '@angular/core/testing';
import { CategoriesService } from './categories.service';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';
import { signal } from '@angular/core';
import { Category } from '@core/models/domain.models';

describe('CategoriesService', () => {
  let service: CategoriesService;
  let mockSupabase: any;
  let mockAuth: any;
  let mockQueryBuilder: any;
  const isAuthSignal = signal(true);

  const initialCategories: Category[] = [
    { id: '1', owner_id: 'u1', name: 'Salary', kind: 'income', created_at: '' },
    { id: '2', owner_id: 'u1', name: 'Food', kind: 'expense', created_at: '' },
    { id: '3', owner_id: 'u1', name: 'Rent', kind: 'expense', created_at: '' },
    { id: '4', owner_id: 'u1', name: 'Emergency', kind: 'savings', created_at: '' },
  ];

  beforeEach(() => {
    isAuthSignal.set(true);
    mockAuth = {
      isAuthenticated: isAuthSignal,
      user: signal({ id: 'u1' }),
    };

    mockQueryBuilder = {};
    mockQueryBuilder.select = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.order = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.delete = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.insert = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.eq = jasmine.createSpy().and.resolveTo({ error: new Error('Delete failed') });
    mockQueryBuilder.single = jasmine.createSpy().and.resolveTo({ data: null, error: null });

    mockSupabase = {
      client: {
        from: jasmine.createSpy().and.returnValue(mockQueryBuilder),
      },
    };

    TestBed.configureTestingModule({
      providers: [
        CategoriesService,
        { provide: AuthService, useValue: mockAuth },
        { provide: SupabaseService, useValue: mockSupabase },
      ],
    });

    service = TestBed.inject(CategoriesService);
    (service as any)._categories.set([...initialCategories]);
  });

  it('should restore category at exact original index when backend delete fails', async () => {
    // Delete 'Food' which is at index 1
    try {
      await service.delete('2');
    } catch {
      // Expected backend error
    }

    const categories = service.categories();
    expect(categories.length).toBe(4);
    expect(categories[1].id).toBe('2'); // Restored back to index 1
    expect(categories.map((c) => c.name)).toEqual(['Salary', 'Food', 'Rent', 'Emergency']);
  });

  describe('create', () => {
    it('reports a clear error on a duplicate instead of downgrading the kind', async () => {
      // A savings category with this name already exists: unique violation.
      (mockQueryBuilder.single as jasmine.Spy).and.resolveTo({
        data: null,
        error: { code: '23505', message: 'duplicate key value violates unique constraint' },
      });

      await expectAsync(service.create('Emergency Fund', 'savings')).toBeRejectedWithError(
        'Category already exists.',
      );

      // Exactly one insert — no expense-kind fallback row was attempted.
      expect(mockQueryBuilder.insert).toHaveBeenCalledTimes(1);
      expect(mockQueryBuilder.insert).toHaveBeenCalledWith({
        owner_id: 'u1',
        name: 'Emergency Fund',
        kind: 'savings',
      });
      // Nothing entered the local list and nothing was marked as savings.
      expect(service.categories().length).toBe(4);
    });

    it('does not fall back to expense for non-constraint errors on savings', async () => {
      // Any failure other than the legacy check constraint — here a
      // connection-style error — used to trigger the expense fallback
      // whenever kind was 'savings'.
      (mockQueryBuilder.single as jasmine.Spy).and.resolveTo({
        data: null,
        error: { code: 'XX000', message: 'connection failure' },
      });

      await expectAsync(service.create('Emergency Fund', 'savings')).toBeRejected();

      expect(mockQueryBuilder.insert).toHaveBeenCalledTimes(1);
      expect(service.categories().length).toBe(4);
    });

    it('keeps the legacy expense fallback only for check-constraint failures', async () => {
      // Old Supabase schema rejects kind='savings' (23514); the fallback
      // stores the row as expense and the domain model stays 'savings'.
      (mockQueryBuilder.single as jasmine.Spy).and.returnValues(
        {
          data: null,
          error: { code: '23514', message: 'violates check constraint "categories_kind_check"' },
        },
        {
          data: {
            id: '9',
            owner_id: 'u1',
            name: 'Emergency Fund',
            kind: 'expense',
            created_at: '',
          },
          error: null,
        },
      );

      const created = await service.create('Emergency Fund', 'savings');

      expect(mockQueryBuilder.insert).toHaveBeenCalledTimes(2);
      expect(mockQueryBuilder.insert.calls.argsFor(1)[0]).toEqual({
        owner_id: 'u1',
        name: 'Emergency Fund',
        kind: 'expense',
      });
      expect(created?.kind).toBe('savings');
      expect(service.categories().some((c) => c.id === '9' && c.kind === 'savings')).toBe(true);
    });
  });
});
