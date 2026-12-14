/**
 * Query hooks for owner and tenant profiles and their documents. Keys: ['owner', id] and
 * ['owners'] (shared with queries.ts), ['tenants', search], ['tenant', id],
 * ['attachments', entityType, entityId].
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateTenantInput,
  DocumentKind,
  UpdateOwnerInput,
  UpdateTenantInput,
} from '@vamar/shared';
import { useMutation } from '@/lib/mutation';
import { qs, request } from './api';
import { keys } from './queries';
import type { FileEntityType } from './queries-v2';
import type { Attachment, OwnerDetail, Tenant } from './types';
import type { TenantDetail, TenantRow } from './types-people';

export const peopleKeys = {
  tenant: (id: string) => ['tenant', id] as const,
  attachments: (entityType: FileEntityType, entityId: string) =>
    ['attachments', entityType, entityId] as const,
};

/** Data entry may keep the profile up to date; the sign-in phone has its own admin action. */
export function useUpdateOwner(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: UpdateOwnerInput) =>
      request<OwnerDetail>(`/api/staff/owners/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.owner(id) });
      void qc.invalidateQueries({ queryKey: ['owners'] });
    },
  });
}

/** The tenants list (the same request and cache as the contract form's tenant picker). */
export function useTenantRows(search?: string) {
  return useQuery({
    queryKey: keys.tenants(search),
    queryFn: () =>
      request<{ items: TenantRow[] }>(`/api/staff/tenants${qs({ search })}`).then((r) => r.items),
  });
}

export function useTenant(id: string) {
  return useQuery({
    queryKey: peopleKeys.tenant(id),
    queryFn: () => request<TenantDetail>(`/api/staff/tenants/${id}`),
    enabled: id !== '',
  });
}

export function useCreateTenantProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTenantInput) =>
      request<Tenant>('/api/staff/tenants', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['tenants'] }),
  });
}

export function useUpdateTenant(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: UpdateTenantInput) =>
      request<Tenant>(`/api/staff/tenants/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: peopleKeys.tenant(id) });
      void qc.invalidateQueries({ queryKey: ['tenants'] });
      // Contract pages show the tenant's details too.
      void qc.invalidateQueries({ queryKey: ['contract'] });
    },
  });
}

/** The files of one owner, tenant, contract or unit. */
export function useAttachments(entityType: FileEntityType, entityId: string, enabled = true) {
  return useQuery({
    queryKey: peopleKeys.attachments(entityType, entityId),
    queryFn: () =>
      request<{ items: Attachment[] }>(
        `/api/staff/attachments${qs({ entityType, entityId })}`,
      ).then((r) => r.items),
    enabled: enabled && entityId !== '',
  });
}

/** Sets or clears what kind of document a file is. */
export function useSetDocKind() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, docKind }: { id: string; docKind: DocumentKind | null }) =>
      request<Attachment>(`/api/staff/attachments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ docKind }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['attachments'] });
      void qc.invalidateQueries({ queryKey: ['expense'] });
      void qc.invalidateQueries({ queryKey: ['work-order'] });
      void qc.invalidateQueries({ queryKey: ['dispute'] });
    },
  });
}
