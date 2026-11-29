import { useQueryClient } from '@tanstack/react-query';
import { Link, useSearch } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import {
  isRenewalDue,
  renewalDueInDays,
  todayInDubai,
  type ContractStatus,
  type PlainDate,
} from '@vamar/shared';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { prefetchContract, useBuildings, useContracts } from '@/lib/queries';
import { useUrlFilters } from '@/lib/url-filters';
import {
  Button,
  Card,
  ContractStatusChip,
  DateText,
  EmptyState,
  ErrorState,
  Money,
  PageHeader,
  Select,
  SkeletonRows,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';
import { LoadMore } from '@/ui/load-more';
import { ResponsiveTable } from '@/ui/responsive-table';
import { SortHeader, useListSort } from '@/ui/sort-header';
import { FilterChip, useDropSearch } from '@/ui/filter-chip';
import { RenewalDueChip } from '@/ui/renewal-suggestion';

const STATUSES: ContractStatus[] = ['draft', 'active', 'expired', 'terminated', 'renewed'];
/** Kept in the URL; `endingWithinDays` (set by the Today panel's link) also ticks the ending box. */
const FILTERS = { status: '', buildingId: '', endingWithinDays: '' };

/** Columns the API sorts this list by (its allow-list). */
const CONTRACTS_SORT = ['unit', 'tenant', 'startDate', 'endDate', 'annualRent', 'status'] as const;

export function ContractsPage() {
  const { t, pick } = useI18n();
  const auth = useAuth();
  const qc = useQueryClient();
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- routes carry no search schema yet
  const search = useSearch({ strict: false }) as {
    endingWithinDays?: number;
    withoutRenewal?: unknown;
  };
  const [filters, setFilters] = useUrlFilters(FILTERS);
  const status = (STATUSES as string[]).includes(filters.status)
    ? (filters.status as ContractStatus)
    : '';
  const buildingId = filters.buildingId;
  const ending = filters.endingWithinDays !== '';
  // The link may ask for another window (the Today panel uses 30 days); 60 is the page's own.
  const linkedDays = Number(filters.endingWithinDays);
  const endingDays =
    Number.isInteger(linkedDays) && linkedDays >= 1 && linkedDays <= 365 ? linkedDays : 60;
  const withoutRenewal = String(search.withoutRenewal) === '1';
  const dropSearch = useDropSearch();
  const buildings = useBuildings();
  const sorting = useListSort(CONTRACTS_SORT);
  const q = useContracts({
    status: status || undefined,
    buildingId: buildingId || undefined,
    endingWithinDays: ending ? endingDays : undefined,
    withoutRenewal: withoutRenewal ? '1' : undefined,
    ...sorting.params,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  const today = todayInDubai();

  return (
    <Page>
      <PageHeader
        title={t('contracts_title')}
        actions={
          auth.hasRole('editor') ? (
            <Button asChild>
              <Link to="/contracts/new">
                <Plus className="size-4" aria-hidden /> {t('contracts_new')}
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap gap-3">
        <Select
          value={status}
          onChange={(e) => {
            setFilters({ status: e.target.value });
          }}
          className="w-44"
          aria-label={t('status')}
        >
          <option value="">{t('all')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`contract_status_${s}` as MessageKey)}
            </option>
          ))}
        </Select>
        <Select
          value={buildingId}
          onChange={(e) => {
            setFilters({ buildingId: e.target.value });
          }}
          className="w-56"
          aria-label={t('building')}
        >
          <option value="">{t('all')}</option>
          {buildings.data?.map((b) => (
            <option key={b.id} value={b.id}>
              {pick(b.nameAr, b.nameEn)}
            </option>
          ))}
        </Select>
        <label className="inline-flex h-11 items-center gap-2 text-[15px]">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={ending}
            onChange={(e) => {
              setFilters({ endingWithinDays: e.target.checked ? String(endingDays) : '' });
            }}
          />
          {t('contracts_endingWithin', { n: endingDays })}
        </label>
        {withoutRenewal ? (
          <FilterChip
            label={t('filter_withoutRenewal')}
            onClear={() => {
              dropSearch(['withoutRenewal']);
            }}
          />
        ) : null}
      </div>

      {q.isPending ? (
        <SkeletonRows cols={5} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('contracts_empty')} />
      ) : (
        <Card className="overflow-x-auto">
          <ResponsiveTable className="w-full min-w-[800px] text-[15px]">
            <thead>
              <tr className="row-line text-[13px] text-ink-soft">
                <SortHeader label={t('unit')} column="unit" state={sorting} />
                <SortHeader label={t('tenant')} column="tenant" state={sorting} />
                <SortHeader label={t('contract_start')} column="startDate" state={sorting} />
                <SortHeader label={t('contract_end')} column="endDate" state={sorting} />
                <SortHeader
                  label={t('contract_rent')}
                  column="annualRent"
                  state={sorting}
                  align="end"
                />
                <th className="px-4 py-2 text-start font-medium">{t('contract_chequeCount')}</th>
                <SortHeader label={t('status')} column="status" state={sorting} />
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr
                  key={c.id}
                  className="row-line hover:bg-sunken last:border-b-0"
                  onMouseEnter={() => {
                    prefetchContract(qc, c.id);
                  }}
                >
                  <td className="px-4 py-3">
                    <Link
                      to="/contracts/$contractId"
                      params={{ contractId: c.id }}
                      className="font-medium hover:underline"
                    >
                      {pick(c.buildingNameAr, c.buildingNameEn)} · {c.unitNo}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{c.tenantName}</td>
                  <td className="px-4 py-3">
                    <DateText date={c.startDate} />
                  </td>
                  <td className="px-4 py-3">
                    <DateText date={c.endDate} />
                    {isRenewalDue(c.status, c.endDate as PlainDate, today) ? (
                      <RenewalDueChip
                        className="ms-2"
                        days={renewalDueInDays(c.endDate as PlainDate, today)}
                      />
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-end">
                    <Money fils={c.annualRentFils} />
                  </td>
                  <td className="px-4 py-3 tnum">{c.chequeCount}</td>
                  <td className="px-4 py-3">
                    <ContractStatusChip status={c.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
          <LoadMore query={q} />
        </Card>
      )}
    </Page>
  );
}
