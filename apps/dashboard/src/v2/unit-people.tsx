/**
 * The unit's people in one place: each current owner with their share and how to reach them, and
 * the current tenant with their contact, ID and contract. Names and shares come with the unit
 * record; phones and e-mails from the owner and tenant pages' own requests (shared caches).
 */
import { useQueries } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { sharePct } from '@vamar/shared';
import { request } from '@/lib/api';
import { usePeopleI18n } from '@/lib/people-messages';
import { useTenant } from '@/lib/people-queries';
import { keys } from '@/lib/queries';
import type { OwnerDetail } from '@/lib/types';
import { DetailItem } from '@/ui/detail-item';
import { Card, ContractStatusChip, DateText, SectionTitle, Skeleton } from '@/ui/primitives';
import { useV2 } from './messages';
import type { UnitRecord } from './types';

/** The active contract that started last, as the tenants list picks the current one. */
export function currentContract(u: UnitRecord): UnitRecord['contracts'][number] | null {
  return (
    u.contracts
      .filter((c) => c.status === 'active')
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0] ?? null
  );
}

export function OwnerAndTenant({ unit: u }: { unit: UnitRecord | undefined }) {
  const { p } = usePeopleI18n();
  return (
    <section>
      <SectionTitle>{p('unit_people')}</SectionTitle>
      {!u ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Owners unit={u} />
          <CurrentTenant unit={u} />
        </div>
      )}
    </section>
  );
}

function Owners({ unit: u }: { unit: UnitRecord }) {
  const { p } = usePeopleI18n();
  const { t, pick, date } = useV2();
  const details = useQueries({
    queries: u.owners.map((o) => ({
      queryKey: keys.owner(o.ownerId),
      queryFn: () => request<OwnerDetail>(`/api/staff/owners/${o.ownerId}`),
      staleTime: 30_000,
    })),
  });
  return (
    <div>
      <h3 className="mb-2 text-[15px] font-semibold">{p('unit_owners')}</h3>
      {u.owners.length === 0 ? (
        <Card className="px-5 py-6 text-[15px] text-ink-soft">{t('records_noOwners')}</Card>
      ) : (
        <Card className="overflow-hidden">
          {u.owners.map((o, i) => {
            const d = details[i];
            return (
              <div
                key={o.ownerId}
                className="row-line flex flex-col gap-2 px-4 py-3 last:border-b-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to="/owners/$ownerId"
                    params={{ ownerId: o.ownerId }}
                    className="font-medium hover:underline"
                  >
                    {pick(o.nameAr, o.nameEn)}
                  </Link>
                  <span className="text-[13px] text-ink-soft tnum">
                    {t('records_share')} {sharePct(o.shareBp)}% · {t('records_since')}{' '}
                    {date(o.fromDate)}
                  </span>
                </div>
                {d?.isPending ? (
                  <Skeleton className="h-10 w-full" />
                ) : (
                  <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    <DetailItem label={p('people_mobile')} value={d?.data?.phoneE164} ltr />
                    <DetailItem label={p('people_email')} value={d?.data?.email} ltr />
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}

function CurrentTenant({ unit: u }: { unit: UnitRecord }) {
  const { p } = usePeopleI18n();
  const contract = currentContract(u);
  const q = useTenant(contract?.tenantId ?? '');
  return (
    <div>
      <h3 className="mb-2 text-[15px] font-semibold">{p('unit_tenant')}</h3>
      {!contract ? (
        <Card className="px-5 py-6 text-[15px] text-ink-soft">{p('unit_noTenant')}</Card>
      ) : (
        <Card className="flex flex-col gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              to="/tenants/$tenantId"
              params={{ tenantId: contract.tenantId }}
              className="font-medium hover:underline"
              aria-label={`${p('tenant_page')}: ${contract.tenantName}`}
            >
              <bdi>{contract.tenantName}</bdi>
            </Link>
            <Link
              to="/contracts/$contractId"
              params={{ contractId: contract.id }}
              className="flex items-center gap-2 text-[13px] text-ink-soft hover:underline"
            >
              {p('unit_contract')}
              <span className="tnum">
                <DateText date={contract.startDate} /> – <DateText date={contract.endDate} />
              </span>
              <ContractStatusChip status={contract.status} />
            </Link>
          </div>
          {q.isPending ? (
            <Skeleton className="h-10 w-full" />
          ) : (
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
              <DetailItem label={p('people_mobile')} value={q.data?.phone} ltr />
              <DetailItem label={p('people_email')} value={q.data?.email} ltr />
              <DetailItem label={p('people_emiratesId')} value={q.data?.emiratesId} ltr />
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
