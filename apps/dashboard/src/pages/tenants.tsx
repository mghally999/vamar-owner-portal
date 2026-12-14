import { Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { usePeopleI18n } from '@/lib/people-messages';
import { useTenantRows } from '@/lib/people-queries';
import { useUrlFilters, useUrlSearchText } from '@/lib/url-filters';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  SkeletonRows,
} from '@/ui/primitives';
import { ResponsiveTable } from '@/ui/responsive-table';
import { Page } from '@/ui/shell';
import { TenantDialog } from '@/ui/tenant-dialog';

/** Kept in the URL so a reload or Back from a tenant brings the same list back. */
const FILTERS = { search: '' };

/** Every tenant with how to reach them and the unit they rent now. */
export function TenantsPage() {
  const { t, p, pick } = usePeopleI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const [{ search: searchTerm }, setFilters] = useUrlFilters(FILTERS);
  const [search, setSearch] = useUrlSearchText(searchTerm, (v) => {
    setFilters({ search: v });
  });
  const [creating, setCreating] = useState(false);
  const q = useTenantRows(searchTerm || undefined);
  const canEdit = auth.hasRole('editor');
  const newButton = canEdit ? (
    <Button
      onClick={() => {
        setCreating(true);
      }}
    >
      <Plus className="size-4" aria-hidden /> {t('tenant_new')}
    </Button>
  ) : null;

  return (
    <Page>
      <PageHeader title={p('tenants_title')} actions={newButton} />
      <Input
        placeholder={p('tenants_search')}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
        }}
        className="max-w-sm"
        aria-label={t('search')}
      />

      {q.isPending ? (
        <SkeletonRows cols={5} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState
          title={searchTerm ? p('tenants_empty_search') : p('tenants_empty')}
          action={searchTerm ? undefined : (newButton ?? undefined)}
        />
      ) : (
        <Card className="overflow-x-auto">
          <ResponsiveTable className="w-full min-w-[760px] text-[15px]">
            <thead>
              <tr className="row-line text-[13px] text-ink-soft">
                <th className="px-4 py-2 text-start font-medium">{p('people_name')}</th>
                <th className="px-4 py-2 text-start font-medium">{p('people_mobile')}</th>
                <th className="px-4 py-2 text-start font-medium">{p('people_email')}</th>
                <th className="px-4 py-2 text-start font-medium">{p('people_emiratesId')}</th>
                <th className="px-4 py-2 text-start font-medium">{p('tenants_current')}</th>
                <th className="px-4 py-2 text-end font-medium">{p('tenants_contracts')}</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((r) => (
                <tr key={r.id} className="row-line hover:bg-sunken last:border-b-0">
                  <td className="px-4 py-3">
                    <Link
                      to="/tenants/$tenantId"
                      params={{ tenantId: r.id }}
                      className="font-medium hover:underline"
                    >
                      <bdi>{r.name}</bdi>
                    </Link>
                    {r.company ? (
                      <span className="block text-[13px] text-ink-soft">
                        <bdi>{r.company}</bdi>
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 tnum">
                    {r.phone ? <bdi dir="ltr">{r.phone}</bdi> : '—'}
                  </td>
                  <td className="px-4 py-3">{r.email ? <bdi dir="ltr">{r.email}</bdi> : '—'}</td>
                  <td className="px-4 py-3 tnum">
                    {r.emiratesId ? <bdi dir="ltr">{r.emiratesId}</bdi> : '—'}
                  </td>
                  <td className="px-4 py-3">
                    {r.currentContract ? (
                      <Link
                        to="/contracts/$contractId"
                        params={{ contractId: r.currentContract.id }}
                        className="hover:underline"
                      >
                        {pick(r.currentContract.buildingNameAr, r.currentContract.buildingNameEn)} ·{' '}
                        {r.currentContract.unitNo}
                      </Link>
                    ) : (
                      <span className="text-ink-soft">{p('tenants_noCurrent')}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-end tnum">{r.contractsCount}</td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
        </Card>
      )}

      {creating ? (
        <TenantDialog
          onClose={() => {
            setCreating(false);
          }}
          onSaved={(saved) => {
            setCreating(false);
            void navigate({ to: '/tenants/$tenantId', params: { tenantId: saved.id } });
          }}
        />
      ) : null}
    </Page>
  );
}
