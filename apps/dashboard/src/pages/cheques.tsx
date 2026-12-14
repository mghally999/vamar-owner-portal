import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useVirtualizer, useWindowVirtualizer } from '@tanstack/react-virtual';
import { Paperclip } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CHEQUE_STATUSES } from '@vamar/shared';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { usePeriodSearch } from '@/lib/period-search';
import { useUrlFilters } from '@/lib/url-filters';
import { prefetchCheque, useBuilding, useBuildings, useCheques } from '@/lib/queries';
import { useHolidaySet, useSettings } from '@/lib/queries-v2';
import { PeriodBar } from '@/ui/period-bar';
import type { ChequeRow } from '@/lib/types';
import { OwnerPicker } from '@/ui/owner-picker';
import { StatusDialog } from '@/ui/status-dialog';
import { BulkBar, BulkStatusDialog, type BulkStatus } from '@/ui/cheque-bulk';
import {
  Button,
  Card,
  ChequeStatusChip,
  DateText,
  EmptyState,
  ErrorState,
  Money,
  PageHeader,
  Select,
  SkeletonRows,
  Toast,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';
import { LoadMore } from '@/ui/load-more';
import { ResponsiveTable, useCardLayout } from '@/ui/responsive-table';
import { SortHeader, useListSort } from '@/ui/sort-header';
import { MobileSelectAll, SelectAllBox } from '@/ui/select-all';

/**
 * The list's own filters, kept in the URL (`?status=` also arrives from the Overview's links,
 * `?unitId=` lists one unit's cheques one by one).
 */
const FILTERS = { status: '', buildingId: '', unitId: '', ownerId: '' };

/** Columns the API sorts this list by (its allow-list). */
const CHEQUES_SORT = ['dueDate', 'unit', 'tenant', 'chequeNo', 'amount', 'status'] as const;

export function ChequesPage() {
  const { t, pick, lang } = useI18n();
  const auth = useAuth();
  const qc = useQueryClient();
  const settings = useSettings();
  const period = usePeriodSearch('this_month', settings.data?.weekStart);
  const holidays = useHolidaySet();
  const [{ status, buildingId, unitId, ownerId }, setFilters] = useUrlFilters(FILTERS);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // A selection is made in one list: other filters or another period start a new one, so the bulk
  // bar never counts or changes cheques that are no longer shown.
  const [bulkStatus, setBulkStatus] = useState<BulkStatus | null>(null);
  const listKey = [status, buildingId, unitId, ownerId, period.period.from, period.period.to].join(
    '|',
  );
  useEffect(() => {
    setSelected(new Set());
    // An open bulk dialog acts on the selection just cleared: close it rather than send nothing.
    setBulkStatus(null);
  }, [listKey]);
  const [statusFor, setStatusFor] = useState<ChequeRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const buildings = useBuildings();
  // The chosen building's units for the unit filter.
  const building = useBuilding(buildingId);
  const sorting = useListSort(CHEQUES_SORT);
  const q = useCheques({
    from: period.period.from,
    to: period.period.to,
    buildingId: buildingId || undefined,
    unitId: unitId || undefined,
    ownerId: ownerId || undefined,
    status: status || undefined,
    ...sorting.params,
  });
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  // Only the rows in view are in the DOM; a long month stays light however far staff scroll.
  // Wider screens scroll the table inside a 70vh box under the filters. On a phone that box held
  // about one and a half cheque cards, so there the list scrolls with the page and the window is
  // what the virtualiser watches; both hooks always run and only the one in use is enabled.
  const cards = useCardLayout();
  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  // Where the rows start on the page, so the window virtualiser knows which cards are in view.
  const [listTop, setListTop] = useState(0);
  useLayoutEffect(() => {
    if (!cards || !bodyRef.current) return;
    const top = Math.round(bodyRef.current.getBoundingClientRect().top + window.scrollY);
    if (top !== listTop) setListTop(top);
  });
  const boxVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 52,
    overscan: 12,
    enabled: !cards,
  });
  const pageVirtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => 320,
    overscan: 4,
    scrollMargin: listTop,
    enabled: cards,
  });
  const virtualizer = cards ? pageVirtualizer : boxVirtualizer;
  const virtualRows = virtualizer.getVirtualItems();
  // Item positions include the scroll margin; the spacer rows inside the table do not.
  const margin = virtualizer.options.scrollMargin;
  const padTop = (virtualRows[0]?.start ?? margin) - margin;
  const padBottom =
    virtualizer.getTotalSize() - ((virtualRows[virtualRows.length - 1]?.end ?? margin) - margin);

  const toggle = (id: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someSelected = rows.some((r) => selected.has(r.id));
  const toggleAll = () => {
    setSelected((s) => {
      const n = new Set(s);
      for (const r of rows) {
        if (allSelected) n.delete(r.id);
        else n.add(r.id);
      }
      return n;
    });
  };
  const editor = auth.hasRole('editor');
  // A link with a unit but no building (from a unit's page): that unit is named from its cheques.
  const linkedUnit = !buildingId && unitId ? rows.find((r) => r.unitId === unitId) : undefined;

  return (
    <Page>
      <PageHeader
        title={t('cheques_title')}
        actions={
          editor ? (
            <Button variant="secondary" asChild>
              <Link to="/cheques/bank-statement">{t('bank_link')}</Link>
            </Button>
          ) : null
        }
      />
      {notice ? <Toast kind="success">{notice}</Toast> : null}
      {editor && selected.size > 0 ? (
        <BulkBar
          count={selected.size}
          onAction={setBulkStatus}
          onClear={() => {
            setSelected(new Set());
          }}
        />
      ) : null}
      <PeriodBar state={period} compare={false} holidays={holidays} />

      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={status}
          onChange={(e) => {
            setFilters({ status: e.target.value });
          }}
          className="w-40"
          aria-label={t('cheque_filter_status')}
        >
          <option value="">
            {t('cheque_filter_status')}: {t('all')}
          </option>
          {CHEQUE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`cheque_status_${s}` as MessageKey)}
            </option>
          ))}
          {/* A link from a tile can filter by several statuses: named, not shown as codes. */}
          {status.includes(',') ? (
            <option value={status}>
              {new Intl.ListFormat(lang, { type: 'disjunction' }).format(
                status
                  .split(',')
                  .filter((s) => (CHEQUE_STATUSES as readonly string[]).includes(s))
                  .map((s) => t(`cheque_status_${s}` as MessageKey)),
              )}
            </option>
          ) : null}
        </Select>
        <Select
          value={buildingId}
          onChange={(e) => {
            // Another building's units are not in the new list: the unit filter starts over.
            setFilters({ buildingId: e.target.value, unitId: '' });
          }}
          className="w-52"
          aria-label={t('cheque_filter_building')}
        >
          <option value="">
            {t('building')}: {t('all')}
          </option>
          {buildings.data?.map((b) => (
            <option key={b.id} value={b.id}>
              {pick(b.nameAr, b.nameEn)}
            </option>
          ))}
        </Select>
        <Select
          value={unitId}
          onChange={(e) => {
            setFilters({ unitId: e.target.value });
          }}
          className="w-40"
          aria-label={t('cheque_filter_unit')}
          disabled={!buildingId && !unitId}
        >
          <option value="">
            {t('unit')}: {t('all')}
          </option>
          {building.data?.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.unitNo}
            </option>
          ))}
          {!buildingId && unitId ? (
            <option value={unitId}>
              {linkedUnit
                ? `${pick(linkedUnit.buildingNameAr, linkedUnit.buildingNameEn)} · ${linkedUnit.unitNo}`
                : t('unit')}
            </option>
          ) : null}
        </Select>
        <OwnerPicker
          value={ownerId}
          onChange={(id) => {
            setFilters({ ownerId: id });
          }}
          className="w-64"
        />
      </div>

      {q.isPending ? (
        <SkeletonRows cols={6} rows={8} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('cheques_empty')} />
      ) : (
        <Card className="overflow-hidden">
          {editor ? (
            <MobileSelectAll
              all={allSelected}
              some={someSelected}
              onToggle={toggleAll}
              label={t('cheque_selectAll')}
            />
          ) : null}
          <div ref={scrollRef} className="md:max-h-[70vh] md:overflow-auto">
            <ResponsiveTable className="w-full min-w-[1000px] text-[15px]">
              <thead>
                <tr className="row-line text-[13px] text-ink-soft">
                  {auth.hasRole('editor') ? (
                    <th className="w-12 px-3 py-2">
                      <SelectAllBox
                        all={allSelected}
                        some={someSelected}
                        onToggle={toggleAll}
                        label={t('all')}
                      />
                    </th>
                  ) : null}
                  <SortHeader label={t('dueDate')} column="dueDate" state={sorting} />
                  <SortHeader label={t('unit')} column="unit" state={sorting} />
                  <SortHeader label={t('tenant')} column="tenant" state={sorting} />
                  <th className="px-3 py-2 text-start font-medium">{t('cheque_contractPeriod')}</th>
                  <SortHeader label={t('cheque_no')} column="chequeNo" state={sorting} />
                  <th className="px-2 py-2 text-center font-medium">{t('cheque_files')}</th>
                  <th className="px-3 py-2 text-start font-medium">{t('cheque_bank')}</th>
                  <SortHeader label={t('amount')} column="amount" state={sorting} align="end" />
                  <SortHeader label={t('status')} column="status" state={sorting} />
                  {auth.hasRole('editor') ? <th className="px-2 py-2" /> : null}
                </tr>
              </thead>
              <tbody ref={bodyRef}>
                {padTop > 0 ? (
                  <tr aria-hidden>
                    <td colSpan={11} style={{ height: padTop, padding: 0, border: 0 }} />
                  </tr>
                ) : null}
                {virtualRows.map((v) => {
                  const c = rows[v.index];
                  if (!c) return null;
                  return (
                    <tr
                      key={c.id}
                      data-index={v.index}
                      ref={virtualizer.measureElement}
                      className="row-line hover:bg-sunken last:border-b-0"
                      onMouseEnter={() => {
                        prefetchCheque(qc, c.id);
                      }}
                    >
                      {auth.hasRole('editor') ? (
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            className="size-5 accent-primary"
                            checked={selected.has(c.id)}
                            onChange={() => {
                              toggle(c.id);
                            }}
                            aria-label={c.chequeNo ?? c.id}
                          />
                        </td>
                      ) : null}
                      <td className="px-3 py-3">
                        <Link
                          to="/cheques/$chequeId"
                          params={{ chequeId: c.id }}
                          className="font-medium hover:underline"
                        >
                          <DateText date={c.dueDate} />
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        {/* One unit's cheques on their own: the unit becomes the filter. */}
                        <button
                          type="button"
                          className="text-start hover:underline"
                          title={t('cheque_onlyUnit')}
                          onClick={() => {
                            setFilters({ buildingId: c.buildingId, unitId: c.unitId });
                          }}
                        >
                          {pick(c.buildingNameAr, c.buildingNameEn)} · {c.unitNo}
                        </button>
                      </td>
                      <td className="px-3 py-3 text-ink-soft">{c.tenantName}</td>
                      <td className="px-3 py-3 text-[13px] text-ink-soft">
                        <ContractPeriod start={c.contractStartDate} end={c.contractEndDate} />
                      </td>
                      <td className="px-3 py-3 tnum">
                        <bdi>{c.chequeNo ?? '—'}</bdi>
                      </td>
                      <td className="px-2 py-3 text-center">
                        <FileMark count={c.attachmentCount} />
                      </td>
                      <td className="px-3 py-3 text-ink-soft">{c.bankName ?? '—'}</td>
                      <td className="px-3 py-3 text-end">
                        <Money fils={c.amountFils} />
                      </td>
                      <td className="px-3 py-3">
                        <ChequeStatusChip status={c.status} />
                      </td>
                      {auth.hasRole('editor') ? (
                        <td className="px-2 py-3 text-end">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setStatusFor(c);
                            }}
                          >
                            {t('cheque_changeStatus')}
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
                {padBottom > 0 ? (
                  <tr aria-hidden>
                    <td colSpan={11} style={{ height: padBottom, padding: 0, border: 0 }} />
                  </tr>
                ) : null}
              </tbody>
            </ResponsiveTable>
          </div>
          <LoadMore query={q} />
        </Card>
      )}

      {statusFor ? (
        <StatusDialog
          cheque={statusFor}
          onClose={() => {
            setStatusFor(null);
          }}
          onDone={() => {
            setStatusFor(null);
            setNotice(t('cheque_statusChanged'));
          }}
        />
      ) : null}
      {bulkStatus ? (
        <BulkStatusDialog
          status={bulkStatus}
          ids={[...selected]}
          labelOf={(id) => rows.find((r) => r.id === id)?.chequeNo ?? id}
          onClose={() => {
            setBulkStatus(null);
          }}
          onDone={(n) => {
            setBulkStatus(null);
            setSelected(new Set());
            setNotice(t('cheque_bulk_done', { n }));
          }}
          onDeselect={(ids) => {
            setBulkStatus(null);
            setSelected((s) => new Set([...s].filter((id) => !ids.includes(id))));
          }}
        />
      ) : null}
    </Page>
  );
}

/** The lease's dates, start to end; each date kept whole in either reading direction. */
function ContractPeriod({ start, end }: { start: string; end: string }) {
  return (
    <span>
      {/* Two lines when the table is tight: the dash stays with the start date. */}
      <span className="whitespace-nowrap">
        <bdi>
          <DateText date={start} />
        </bdi>
        {' –'}
      </span>{' '}
      <bdi>
        <DateText date={end} />
      </bdi>
    </span>
  );
}

/** A paperclip when the cheque has a photo or PDF, with the count for screen readers. */
function FileMark({ count }: { count: number }) {
  const { t } = useI18n();
  if (count <= 0)
    return (
      <span className="text-ink-faint" title={t('cheque_noFiles')}>
        <span aria-hidden>—</span>
        <span className="sr-only">{t('cheque_noFiles')}</span>
      </span>
    );
  const label = t('cheque_hasFiles', { n: count });
  return (
    <span className="inline-flex items-center gap-1 text-primary" title={label}>
      <Paperclip className="size-4" aria-hidden />
      <span className="sr-only">{label}</span>
      {count > 1 ? (
        <span className="text-[13px] tnum" aria-hidden>
          {count}
        </span>
      ) : null}
    </span>
  );
}
