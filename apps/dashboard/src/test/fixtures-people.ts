/** Tenant rows and details as GET /tenants and GET /tenants/:id send them. */
import type { TenantDetail, TenantRow } from '@/lib/types-people';
import { tenant } from './fixtures';

export function tenantRow(t: Partial<TenantRow> = {}): TenantRow {
  return {
    ...tenant({
      email: 'sara.khan@example.com',
      company: 'Khan Trading LLC',
      emiratesId: '784-1990-1234567-1',
      passportNo: 'P9876543',
      nationality: 'Pakistani',
    }),
    contractsCount: 2,
    currentContract: {
      id: 'con-1',
      unitId: 'unit-801',
      unitNo: '801',
      buildingId: 'bld-1',
      buildingNameAr: 'برج النور',
      buildingNameEn: 'Al Noor Tower',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      status: 'active',
    },
    ...t,
  };
}

export function tenantDetail(t: Partial<TenantDetail> = {}): TenantDetail {
  const { contractsCount: _n, currentContract: _c, ...row } = tenantRow();
  return {
    ...row,
    notes: 'Pays by bank transfer when a cheque is late.',
    contracts: [
      {
        id: 'con-1',
        status: 'active',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        annualRentFils: 9_500_000,
        unitId: 'unit-801',
        unitNo: '801',
        buildingId: 'bld-1',
        buildingNameAr: 'برج النور',
        buildingNameEn: 'Al Noor Tower',
      },
      {
        id: 'con-0',
        status: 'renewed',
        startDate: '2025-01-01',
        endDate: '2025-12-31',
        annualRentFils: 9_000_000,
        unitId: 'unit-801',
        unitNo: '801',
        buildingId: 'bld-1',
        buildingNameAr: 'برج النور',
        buildingNameEn: 'Al Noor Tower',
      },
    ],
    ...t,
  };
}
