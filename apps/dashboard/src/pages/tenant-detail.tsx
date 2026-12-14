import { Link, useParams } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { ApiRequestError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { usePeopleI18n } from '@/lib/people-messages';
import { useTenant } from '@/lib/people-queries';
import { DetailItem } from '@/ui/detail-item';
import { EntityDocuments } from '@/ui/entity-documents';
import {
  Button,
  Card,
  ContractStatusChip,
  DateText,
  EmptyState,
  ErrorState,
  Money,
  PageHeader,
  SectionTitle,
  Skeleton,
  Toast,
} from '@/ui/primitives';
import { ResponsiveTable } from '@/ui/responsive-table';
import { Page } from '@/ui/shell';
import { TenantDialog } from '@/ui/tenant-dialog';

/** One tenant: how to reach them, their identity papers and every contract they signed. */
export function TenantDetailPage() {
  const tenantId = useParams({ strict: false }).tenantId ?? '';
  const { t, p, pick } = usePeopleI18n();
  const auth = useAuth();
  const q = useTenant(tenantId);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const canEdit = auth.hasRole('editor');

  // An unknown tenant is not a failure to retry every 10 seconds: it says so and links back.
  if (q.isError && q.error instanceof ApiRequestError && q.error.status === 404)
    return (
      <Page>
        <EmptyState
          title={p('tenant_notFound')}
          action={
            <Link to="/tenants" className="font-medium text-primary hover:underline">
              {p('tenants_title')}
            </Link>
          }
        />
      </Page>
    );
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const r = q.data;

  return (
    <Page>
      <PageHeader
        title={r ? r.name : ''}
        subtitle={r?.company ? <bdi>{r.company}</bdi> : undefined}
        actions={
          r && canEdit ? (
            <Button
              variant="secondary"
              onClick={() => {
                setNotice(null);
                setEditing(true);
              }}
            >
              <Pencil className="size-4" aria-hidden />
              {p('people_edit')}
            </Button>
          ) : null
        }
      />
      {notice ? <Toast kind="success">{notice}</Toast> : null}

      <section>
        <SectionTitle>{p('people_identity')}</SectionTitle>
        {!r ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <Card className="grid gap-x-6 gap-y-4 px-6 py-5 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem label={p('people_mobile')} value={r.phone} ltr />
            <DetailItem label={p('people_email')} value={r.email} ltr />
            <DetailItem label={p('people_company')} value={r.company} />
            <DetailItem label={p('people_emiratesId')} value={r.emiratesId} ltr />
            <DetailItem label={p('people_passportNo')} value={r.passportNo} ltr />
            <DetailItem label={p('people_nationality')} value={r.nationality} />
          </Card>
        )}
      </section>

      {r?.notes ? (
        <section>
          <SectionTitle>{p('people_notes')}</SectionTitle>
          <Card className="px-5 py-4 text-[15px] whitespace-pre-line" as="div">
            <bdi>{r.notes}</bdi>
          </Card>
        </section>
      ) : null}

      <section>
        <SectionTitle>{p('tenants_contracts')}</SectionTitle>
        {!r ? (
          <Skeleton className="h-24 w-full" />
        ) : r.contracts.length === 0 ? (
          <Card className="px-5 py-6 text-[15px] text-ink-soft">{p('tenant_contracts_empty')}</Card>
        ) : (
          <Card className="overflow-x-auto">
            <ResponsiveTable className="w-full min-w-[640px] text-[15px]">
              <thead>
                <tr className="row-line text-[13px] text-ink-soft">
                  <th className="px-4 py-2 text-start font-medium">{p('tenant_unit')}</th>
                  <th className="px-4 py-2 text-start font-medium">{p('tenant_period')}</th>
                  <th className="px-4 py-2 text-end font-medium">{p('tenant_rent')}</th>
                  <th className="px-4 py-2 text-start font-medium">{t('status')}</th>
                </tr>
              </thead>
              <tbody>
                {r.contracts.map((c) => (
                  <tr key={c.id} className="row-line last:border-b-0">
                    <td className="px-4 py-3">
                      <Link
                        to="/contracts/$contractId"
                        params={{ contractId: c.id }}
                        className="font-medium hover:underline"
                      >
                        {pick(c.buildingNameAr, c.buildingNameEn)} · {c.unitNo}
                      </Link>
                    </td>
                    <td className="px-4 py-3 tnum">
                      <DateText date={c.startDate} /> – <DateText date={c.endDate} />
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Money fils={c.annualRentFils} />
                    </td>
                    <td className="px-4 py-3">
                      <ContractStatusChip status={c.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          </Card>
        )}
      </section>

      <section>
        <SectionTitle>{p('people_documents')}</SectionTitle>
        <EntityDocuments entityType="tenant" entityId={tenantId} canEdit={canEdit} />
      </section>

      {r && editing ? (
        <TenantDialog
          tenant={r}
          onClose={() => {
            setEditing(false);
          }}
          onSaved={() => {
            setEditing(false);
            setNotice(p('people_saved'));
          }}
        />
      ) : null}
    </Page>
  );
}
