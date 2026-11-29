import { FlashList } from '@shopify/flash-list';
import { Link } from 'expo-router';
import { Pressable, View } from 'react-native';
import { DISPUTE_STATUS_LABEL, DISPUTE_TYPE_LABEL } from '@/lib/shared';
import { useI18n } from '@/lib/i18n';
import { useDisputes } from '@/lib/queries';
import type { DisputeItem } from '@/lib/types';
import { Card, DateText, EmptyState, ErrorState, Money, Row, Skeleton, Text } from '@/ui';
import { LoadMoreError } from '@/ui/load-more-error';
import { ltrIn } from '@/lib/bidi';

/** Disputes tab: newest first, loaded page by page as the owner scrolls. */
export default function DisputesScreen() {
  const { t: tr, pick, lang } = useI18n();
  const q = useDisputes();
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];

  if (q.isPending) {
    return (
      <View style={{ padding: 16, gap: 12 }}>
        <Skeleton height={96} radius={12} />
        <Skeleton height={96} radius={12} />
      </View>
    );
  }
  if (q.isError && !q.data) {
    return (
      <View style={{ padding: 16 }}>
        <ErrorState onRetry={() => void q.refetch()} />
      </View>
    );
  }
  if (rows.length === 0) {
    return (
      <View style={{ padding: 16 }}>
        <EmptyState title={tr('disputes_empty')} />
      </View>
    );
  }

  return (
    <FlashList<DisputeItem>
      data={rows}
      keyExtractor={(d) => d.id}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
      onEndReached={() => {
        if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
      }}
      ListFooterComponent={<LoadMoreError query={q} />}
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
      renderItem={({ item: d }) => (
        <Link href={{ pathname: '/dispute/[id]', params: { id: d.id } }} asChild>
          <Pressable accessibilityRole="button" style={{ marginTop: 12 }}>
            <Card style={{ padding: 16, gap: 6 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text weight="semibold">{DISPUTE_TYPE_LABEL[d.type][lang]}</Text>
                <Text variant="caption" weight="medium" color="soft">
                  {DISPUTE_STATUS_LABEL[d.status][lang]}
                </Text>
              </Row>
              <Text variant="secondary" color="soft">
                {pick(d.buildingNameAr, d.buildingNameEn)} {ltrIn(lang, d.unitNo)}
                {d.tenantName ? ` · ${ltrIn(lang, d.tenantName)}` : ''}
              </Text>
              {/* One line each: side by side, both halves wrapped mid-number on a phone. */}
              <Text variant="caption" color="faint" tnum>
                {tr('dispute_case')} {ltrIn(lang, d.caseNo)}
                {d.chequeNos.length
                  ? ` · ${tr('dispute_chequeNos', { nos: d.chequeNos.map((no) => ltrIn(lang, no)).join(lang === 'ar' ? '، ' : ', ') })}`
                  : ''}
              </Text>
              {d.nextHearingDate ? (
                <Text variant="caption" color="faint" tnum>
                  {tr('dispute_hearing')}{' '}
                  <DateText date={d.nextHearingDate} variant="caption" color="faint" />
                </Text>
              ) : null}
              {d.amountClaimedFils ? (
                // The owner's share of the claim, as the API sends it to an owner.
                <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                  <Text variant="caption" color="faint">
                    {tr('dispute_claimed')}
                  </Text>
                  <Money fils={d.amountClaimedFils} variant="secondary" />
                </Row>
              ) : null}
            </Card>
          </Pressable>
        </Link>
      )}
    />
  );
}
