/** Response shapes of the staff tenant routes (GET /tenants, GET /tenants/:id). */
import type { ContractStatus } from '@vamar/shared';
import type { Tenant } from './types';

/** The tenant's active contract with the latest start, as the list shows it. */
export interface TenantCurrentContract {
  id: string;
  unitId: string;
  unitNo: string;
  buildingId: string;
  buildingNameAr: string;
  buildingNameEn: string;
  startDate: string;
  endDate: string;
  status: ContractStatus;
}

export interface TenantRow extends Tenant {
  contractsCount: number;
  currentContract: TenantCurrentContract | null;
}

export interface TenantContract {
  id: string;
  status: ContractStatus;
  startDate: string;
  endDate: string;
  annualRentFils: number;
  unitId: string;
  unitNo: string;
  buildingId: string;
  buildingNameAr: string;
  buildingNameEn: string;
}

export interface TenantDetail extends Tenant {
  /** Newest start first. */
  contracts: TenantContract[];
}
