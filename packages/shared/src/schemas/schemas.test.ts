import { describe, expect, it } from 'vitest';
import {
  bulkChequeStatusChangeSchema,
  bulkExpenseActionSchema,
  expenseVisibilitySchema,
  MAX_BULK_EXPENSES,
  chequeStatusChangeSchema,
  createContractSchema,
  createOwnerSchema,
  createTenantSchema,
  ibanSchema,
  nationalIdSchema,
  paginationQuerySchema,
  updateOwnerSchema,
  updateTenantSchema,
  phoneE164Schema,
  plainDateSchema,
  setUnitOwnersSchema,
} from './index.js';

const UUID = '018f3f1e-7b4a-7c1d-9a2b-3c4d5e6f7a8b';

describe('common schemas', () => {
  it('phone must be E.164', () => {
    expect(phoneE164Schema.safeParse('+971501234567').success).toBe(true);
    expect(phoneE164Schema.safeParse('0501234567').success).toBe(false);
    expect(phoneE164Schema.safeParse('+971 50 123 4567').success).toBe(false);
  });

  it('plain dates must be real dates', () => {
    expect(plainDateSchema.safeParse('2026-02-28').success).toBe(true);
    expect(plainDateSchema.safeParse('2026-02-30').success).toBe(false);
  });

  it('pagination coerces and bounds limit', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(paginationQuerySchema.parse({ limit: '20' })).toEqual({ limit: 20 });
    expect(paginationQuerySchema.safeParse({ limit: 1000 }).success).toBe(false);
  });
});

describe('owner and ownership', () => {
  it('owner defaults', () => {
    const o = createOwnerSchema.parse({
      nameAr: 'أحمد',
      nameEn: 'Ahmed',
      phoneE164: '+971501234567',
    });
    expect(o.preferredLang).toBe('ar');
    expect(o.email).toBeNull();
    expect(o.iban).toBeNull();
    expect(o.emiratesId).toBeNull();
    expect(o.address).toBe('');
  });

  it('owner profile: IDs, passport and bank details are checked', () => {
    const o = createOwnerSchema.parse({
      nameAr: 'أحمد',
      nameEn: 'Ahmed',
      phoneE164: '+971501234567',
      emiratesId: '784-1985-1234567-1',
      passportNo: 'N1234567',
      altPhone: '+971551112233',
      bankName: 'Emirates NBD',
      bankAccountName: 'Ahmed Ali',
      iban: 'ae07 0331 2345 6789 0123 456',
      bankAccountNo: '1012345678901',
    });
    expect(o.iban).toBe('AE070331234567890123456');
    expect(o.emiratesId).toBe('784-1985-1234567-1');
    expect(ibanSchema.safeParse('AE07').success).toBe(false);
    expect(ibanSchema.safeParse('not an iban at all').success).toBe(false);
    expect(nationalIdSchema.safeParse('784-1985-1234567-1').success).toBe(true);
    expect(nationalIdSchema.safeParse('ABC-123').success).toBe(false);
    expect(
      createOwnerSchema.safeParse({
        nameAr: 'أ',
        nameEn: 'A',
        phoneE164: '+971501234567',
        passportNo: 'x!',
      }).success,
    ).toBe(false);
  });

  it('a partial owner update leaves the fields it does not name alone', () => {
    const patch = updateOwnerSchema.parse({ nameEn: 'Ahmed Ali' });
    expect(patch).toEqual({ nameEn: 'Ahmed Ali' });
    expect(updateOwnerSchema.parse({ iban: null })).toEqual({ iban: null });
    expect(updateTenantSchema.parse({ phone: '+971501234567' })).toEqual({
      phone: '+971501234567',
    });
  });

  it('tenant ID details are optional and checked', () => {
    const t = createTenantSchema.parse({ name: 'Sara' });
    expect(t.emiratesId).toBeNull();
    expect(t.passportNo).toBeNull();
    expect(createTenantSchema.safeParse({ name: 'Sara', emiratesId: 'abc' }).success).toBe(false);
  });

  it('shares are bounded (sum is checked by the service)', () => {
    expect(
      setUnitOwnersSchema.safeParse({
        fromDate: '2026-01-01',
        owners: [{ ownerId: UUID, shareBp: 10000 }],
      }).success,
    ).toBe(true);
    expect(
      setUnitOwnersSchema.safeParse({
        fromDate: '2026-01-01',
        owners: [{ ownerId: UUID, shareBp: 0 }],
      }).success,
    ).toBe(false);
    expect(setUnitOwnersSchema.safeParse({ fromDate: '2026-01-01', owners: [] }).success).toBe(
      false,
    );
  });
});

describe('contracts', () => {
  const base = {
    unitId: UUID,
    tenantId: UUID,
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    annualRentFils: 10_000_000,
    chequeCount: 4,
  };

  it('accepts a contract without a grid (API generates dates)', () => {
    expect(createContractSchema.safeParse(base).success).toBe(true);
  });

  it('rejects reversed dates and a grid of the wrong length', () => {
    expect(createContractSchema.safeParse({ ...base, endDate: '2025-12-31' }).success).toBe(false);
    expect(
      createContractSchema.safeParse({
        ...base,
        cheques: [
          { seq: 1, dueDate: '2026-01-01', amountFils: null, chequeNo: null, bankName: null },
        ],
      }).success,
    ).toBe(false);
  });

  it('grid amounts must be positive when present', () => {
    const cheques = Array.from({ length: 4 }, (_, i) => ({
      seq: i + 1,
      dueDate: '2026-01-01',
      amountFils: i === 0 ? 0 : null,
      chequeNo: null,
      bankName: null,
    }));
    expect(createContractSchema.safeParse({ ...base, cheques }).success).toBe(false);
  });
});

describe('cheque status changes', () => {
  it('bulk takes deposited, cleared or bounced with a date, cancelled without one, and a reason for bounces', () => {
    const ok = { ids: [UUID], status: 'deposited', date: '2026-11-03' };
    expect(bulkChequeStatusChangeSchema.safeParse(ok).success).toBe(true);
    expect(bulkChequeStatusChangeSchema.safeParse({ ...ok, status: 'replaced' }).success).toBe(
      false,
    );
    expect(bulkChequeStatusChangeSchema.safeParse({ ...ok, status: 'cancelled' }).success).toBe(
      true,
    );
    expect(
      bulkChequeStatusChangeSchema.safeParse({ ids: [UUID], status: 'cancelled', note: 'Ended' })
        .success,
    ).toBe(true);
    expect(bulkChequeStatusChangeSchema.safeParse({ ids: [UUID], status: 'cleared' }).success).toBe(
      false,
    );
    expect(bulkChequeStatusChangeSchema.safeParse({ ...ok, date: '03/11/2026' }).success).toBe(
      false,
    );
    expect(bulkChequeStatusChangeSchema.safeParse({ ...ok, status: 'bounced' }).success).toBe(
      false,
    );
    expect(
      bulkChequeStatusChangeSchema.safeParse({ ...ok, status: 'bounced', reason: 'Funds' }).success,
    ).toBe(true);
    expect(
      bulkChequeStatusChangeSchema.safeParse({ ...ok, ids: Array(201).fill(UUID) }).success,
    ).toBe(false);
  });

  it('single change accepts a replacement block', () => {
    const r = chequeStatusChangeSchema.safeParse({
      to: 'replaced',
      replacement: { dueDate: '2026-11-01', amountFils: 100, chequeNo: '12', bankName: 'ENBD' },
    });
    expect(r.success).toBe(true);
  });
});

describe('expense bulk actions', () => {
  it('takes 1 to 200 ids and one of post, discard, show or hide, with an optional note', () => {
    const ok = { ids: [UUID], action: 'post' };
    expect(bulkExpenseActionSchema.safeParse(ok).success).toBe(true);
    for (const action of ['discard', 'show', 'hide'])
      expect(bulkExpenseActionSchema.safeParse({ ...ok, action }).success).toBe(true);
    expect(bulkExpenseActionSchema.safeParse({ ...ok, action: 'void' }).success).toBe(false);
    expect(bulkExpenseActionSchema.safeParse({ ...ok, ids: [] }).success).toBe(false);
    expect(bulkExpenseActionSchema.safeParse({ ...ok, ids: ['not-a-uuid'] }).success).toBe(false);
    expect(
      bulkExpenseActionSchema.safeParse({ ...ok, ids: Array(MAX_BULK_EXPENSES).fill(UUID) })
        .success,
    ).toBe(true);
    expect(
      bulkExpenseActionSchema.safeParse({ ...ok, ids: Array(MAX_BULK_EXPENSES + 1).fill(UUID) })
        .success,
    ).toBe(false);
    expect(bulkExpenseActionSchema.parse({ ...ok, note: '  checked  ' }).note).toBe('checked');
    expect(bulkExpenseActionSchema.safeParse({ ...ok, note: 'x'.repeat(501) }).success).toBe(false);
  });

  it('a single visibility change needs the switch', () => {
    expect(expenseVisibilitySchema.safeParse({ visibleToOwner: false }).success).toBe(true);
    expect(expenseVisibilitySchema.safeParse({}).success).toBe(false);
  });
});
