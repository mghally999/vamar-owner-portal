import { FlashList } from '@shopify/flash-list';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { CHEQUE_STATUSES, todayInDubai, type PlainDate, sharePct } from '@/lib/shared';
import { groupByDay } from '@/lib/calendar';
import {
  chequeStatusFromParam,
  chequeStatusParam,
  PENDING,
  type ChequeStatusFilter,
} from '@/lib/cheque-filter';
import { tooLongForCalendar } from '@/lib/period-limits';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { usePeriod } from '@/lib/period';
import { useBuildings, useCalendar, useCheques, useMe } from '@/lib/queries';
import type { ChequeItem } from '@/lib/types';
import { Card, EmptyState, ErrorState, Money, Row, Skeleton, StatusChip, Text } from '@/ui';
import { Agenda, Legend, MonthGrid } from '@/ui/calendar';
import { PeriodSwitcher } from '@/ui/period-switcher';
import { FilterChip, FilterChipRow } from '@/ui/filter-chip';
import { Segmented } from '@/ui/segmented';
import { LoadMoreError } from '@/ui/load-more-error';
import { ltrIn, percentText } from '@/lib/bidi';

type Section = { kind: 'header'; date: string } | { kind: 'cheque'; cheque: ChequeItem };

/**
 * Cheques tab: the shared period switcher, property and status filters, a List | Calendar toggle.
 * Home's figures open it with a status (`?status=cleared`, or `all`), which sets the status filter.
 */
export default function ChequesScreen() {
  const { t: tr, pick, date, lang } = useI18n();
  const params = useLocalSearchParams<{ status?: string }>();
  const { selection, setSelection, period } = usePeriod();
  const settings = useMe().data?.settings;
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [buildingId, setBuildingId] = useState<string | undefined>();
  const router = useRouter();
  const [status, setStatus] = useState<ChequeStatusFilter | undefined>(
    chequeStatusFromParam(params.status),
  );
  // Each link from Home names its filter ("all" included), so every visit from there applies it.
  useEffect(() => {
    setStatus(chequeStatusFromParam(params.status));
  }, [params.status]);
  // A chip writes its choice into the address too: the next link from Home then differs from it
  // and applies, even when it names the status the owner had before choosing the chip.
  const chooseStatus = (s: ChequeStatusFilter | undefined) => {
    setStatus(s);
    router.setParams({ status: chequeStatusParam(s) });
  };
  const buildings = useBuildings();
  const q = useCheques({ from: period.from, to: period.to, buildingId, status });
  // The calendar endpoint takes at most 400 days: a longer custom period gets a hint instead of
  // a request that is refused every time.
  const calendarTooLong = tooLongForCalendar(period.from, period.to);
  // Only the Calendar view shows it: the List view (the default) does not fetch it.
  const cal = useCalendar(period.from, period.to, ['cheque_due', 'holiday'], {
    enabled: view === 'calendar' && !calendarTooLong,
  });
  const [tappedDay, setSelectedDay] = useState<PlainDate | null>(null);
  // A day tapped in another period is not one the calendar has loaded: no day list for it.
  const selectedDay =
    tappedDay !== null && tappedDay >= period.from && tappedDay <= period.to ? tappedDay : null;

  const rows = useMemo<Section[]>(() => {
    const items = q.data?.pages.flatMap((p) => p.items) ?? [];
    const out: Section[] = [];
    let last = '';
    for (const c of items) {
      if (c.dueDate !== last) {
        out.push({ kind: 'header', date: c.dueDate });
        last = c.dueDate;
      }
      out.push({ kind: 'cheque', cheque: c });
    }
    return out;
  }, [q.data]);

  const header = (
    <View style={{ paddingHorizontal: 16, gap: 8 }}>
      <PeriodSwitcher value={selection} onChange={setSelection} weekStart={settings?.weekStart} />
      <Segmented
        options={[
          { value: 'list', label: tr('cheques_view_list') },
          { value: 'calendar', label: tr('cheques_view_calendar') },
        ]}
        value={view}
        onChange={setView}
      />
      {view === 'list' ? (
        <>
          <FilterChipRow>
            <FilterChip
              label={tr('cheques_filter_all')}
              active={buildingId === undefined}
              onPress={() => {
                setBuildingId(undefined);
              }}
            />
            {buildings.data?.map((b) => (
              <FilterChip
                key={b.id}
                label={pick(b.nameAr, b.nameEn)}
                active={buildingId === b.id}
                onPress={() => {
                  setBuildingId(b.id);
                }}
              />
            ))}
          </FilterChipRow>
          <FilterChipRow>
            <FilterChip
              label={tr('cheques_filter_status')}
              active={status === undefined}
              onPress={() => {
                chooseStatus(undefined);
              }}
            />
            <FilterChip
              label={tr('cheques_filter_pending')}
              active={status === PENDING}
              onPress={() => {
                chooseStatus(PENDING);
              }}
            />
            {CHEQUE_STATUSES.map((s) => (
              <FilterChip
                key={s}
                label={tr(`status_${s}` as MessageKey)}
                active={status === s}
                onPress={() => {
                  chooseStatus(s);
                }}
              />
            ))}
          </FilterChipRow>
        </>
      ) : null}
    </View>
  );

  if (view === 'calendar' && calendarTooLong) {
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 32, gap: 12 }}>
        {header}
        <View style={{ paddingHorizontal: 16 }}>
          <EmptyState title={tr('cheques_calendar_tooLong')} />
        </View>
      </ScrollView>
    );
  }

  if (view === 'calendar') {
    const items = cal.data?.items ?? [];
    const byDay = groupByDay(items.filter((i) => i.kind === 'cheque_due'));
    const holidays = new Set(cal.data?.holidays ?? []);
    const months = monthsOf(period.from, period.to);
    const today = todayInDubai();
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 32, gap: 12 }}>
        {header}
        <View style={{ paddingHorizontal: 16, gap: 12 }}>
          {cal.isError ? <ErrorState onRetry={() => void cal.refetch()} /> : null}
          {cal.isPending ? <Skeleton height={260} radius={24} /> : null}
          {months.map(([y, m]) => {
            const key = `${y}-${String(m).padStart(2, '0')}`;
            return (
              <View key={key} testID={`calendar-month-${key}`} style={{ gap: 12 }}>
                <Card style={{ padding: 12, gap: 6 }}>
                  <Text variant="secondary" weight="medium" tnum>
                    {date(`${key}-01`).replace(/^1 /, '')}
                  </Text>
                  <MonthGrid
                    year={y}
                    month={m}
                    weekStart={settings?.weekStart ?? 'monday'}
                    today={today}
                    selected={selectedDay}
                    byDay={byDay}
                    holidays={holidays}
                    onSelect={setSelectedDay}
                  />
                </Card>
                {/* The tapped day's cheques right under its month: under twelve months they
                    were out of sight, and the tap seemed to do nothing. */}
                {selectedDay?.startsWith(key) ? (
                  <View testID="calendar-day-list">
                    <Agenda
                      items={items}
                      from={selectedDay}
                      to={selectedDay}
                      emptyText={tr('calendar_dayEmpty')}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
          <Legend kinds={['cheque_due', 'holiday']} />
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {header}
      {q.isPending ? (
        <View style={{ padding: 16, gap: 12 }}>
          <Skeleton width={120} height={14} />
          <Skeleton height={76} radius={12} />
          <Skeleton height={76} radius={12} />
          <Skeleton height={76} radius={12} />
        </View>
      ) : q.isError && !q.data ? (
        <View style={{ padding: 16 }}>
          <ErrorState onRetry={() => void q.refetch()} />
        </View>
      ) : rows.length === 0 ? (
        <View style={{ padding: 16 }}>
          <EmptyState title={tr('cheques_empty')} />
        </View>
      ) : (
        <FlashList<Section>
          data={rows}
          keyExtractor={(item) => (item.kind === 'header' ? `h-${item.date}` : item.cheque.id)}
          getItemType={(item) => item.kind}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
          onEndReached={() => {
            if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
          }}
          ListFooterComponent={<LoadMoreError query={q} />}
          onRefresh={() => void q.refetch()}
          refreshing={q.isRefetching}
          renderItem={({ item }) =>
            item.kind === 'header' ? (
              <Text
                variant="caption"
                weight="medium"
                color="soft"
                tnum
                style={{ marginTop: 16, marginBottom: 6 }}
              >
                {date(item.date)}
              </Text>
            ) : (
              <Link href={{ pathname: '/cheque/[id]', params: { id: item.cheque.id } }} asChild>
                <Pressable accessibilityRole="button" style={{ marginBottom: 8 }}>
                  <Card style={{ padding: 14, gap: 6 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Money fils={item.cheque.amountFils} variant="heading" weight="semibold" />
                      <StatusChip status={item.cheque.status} />
                    </Row>
                    <Text variant="secondary" color="soft">
                      {pick(item.cheque.buildingNameAr, item.cheque.buildingNameEn)}{' '}
                      {ltrIn(lang, item.cheque.unitNo)} · {ltrIn(lang, item.cheque.tenantName)}
                    </Text>
                    <Row style={{ gap: 10 }}>
                      <Text variant="caption" color="faint" tnum>
                        {tr('cheque_no')} {ltrIn(lang, item.cheque.chequeNo ?? '—')}
                      </Text>
                      {item.cheque.shared ? (
                        <Text variant="caption" color="faint" tnum>
                          {tr('cheque_yourShare', {
                            pct: percentText(sharePct(item.cheque.shareBp), lang),
                          })}
                        </Text>
                      ) : null}
                    </Row>
                  </Card>
                </Pressable>
              </Link>
            )
          }
        />
      )}
    </View>
  );
}

/** The [year, month] pairs a period touches, at most twelve (the calendar view shows a year at most). */
function monthsOf(from: string, to: string): [number, number][] {
  const out: [number, number][] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  while ((y < ty || (y === ty && m <= tm)) && out.length < 12) {
    out.push([y, m]);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}
