import { Link, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { DISPUTE_STATUS_LABEL, DISPUTE_TYPE_LABEL } from '@/lib/shared';
import { dubaiDay } from '@/lib/dubai-day';
import { useI18n } from '@/lib/i18n';
import { useDispute } from '@/lib/queries';
import {
  Card,
  DateText,
  EmptyState,
  Money,
  Row,
  SectionTitle,
  Separator,
  Skeleton,
  StatusChip,
  Text,
  layout,
  textAlignEnd,
} from '@/ui';
import { AskVamar } from '@/ui/ask-vamar';
import { QueryErrorState } from '@/ui/query-error';
import { FreeText } from '@/ui/free-text';
import { isolateIfForeign } from '@/lib/bidi';
import { useTheme } from '@/lib/theme';
import { Icon } from '@/ui/icon';
import { ltrIn } from '@/lib/bidi';

/** One case: case number and the cheque number(s), bank, amount, due and bounce dates and reason, then the updates. */
export default function DisputeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const { t: tr, pick, lang, date, isRTL } = useI18n();
  const q = useDispute(id);
  const d = q.data;
  if (q.isError && !q.data)
    return <QueryErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ScrollView contentContainerStyle={layout.screen}>
      <View style={{ gap: 4, paddingVertical: 8 }}>
        {d ? (
          <>
            <Text variant="caption" weight="medium" color="soft" tnum>
              {tr('dispute_case')} {ltrIn(lang, d.caseNo)} · {DISPUTE_STATUS_LABEL[d.status][lang]}
            </Text>
            <Text variant="title" weight="semibold">
              {DISPUTE_TYPE_LABEL[d.type][lang]}
            </Text>
            {d.chequeNos.length ? (
              <Text variant="secondary" weight="medium" tnum>
                {tr('dispute_chequeNos', {
                  nos: d.chequeNos.map((no) => ltrIn(lang, no)).join(lang === 'ar' ? '، ' : ', '),
                })}
              </Text>
            ) : null}
            <Link href={{ pathname: '/unit/[id]', params: { id: d.unitId } }} asChild>
              <Pressable accessibilityRole="button">
                <Row style={{ gap: 4 }}>
                  <Text variant="secondary" color="primary" style={{ flexShrink: 1 }}>
                    {pick(d.buildingNameAr, d.buildingNameEn)} {ltrIn(lang, d.unitNo)}
                    {d.tenantName ? ` · ${ltrIn(lang, d.tenantName)}` : ''}
                  </Text>
                  <View testID="link-chevron">
                    <Icon name="chevronRow" color={t.colors.primary} flip={!isRTL} />
                  </View>
                </Row>
              </Pressable>
            </Link>
          </>
        ) : (
          <>
            <Skeleton width={160} height={14} />
            <Skeleton width={240} height={28} />
          </>
        )}
      </View>

      {d ? (
        <Card style={{ paddingHorizontal: 16 }}>
          {[
            [
              tr('dispute_claimed'),
              d.amountClaimedFils ? (
                <Money key="m" fils={d.amountClaimedFils} variant="secondary" />
              ) : (
                '—'
              ),
            ],
            [tr('dispute_hearing'), d.nextHearingDate ? date(d.nextHearingDate) : '—'],
            [tr('dispute_opened'), date(dubaiDay(d.openedAt))],
          ].map(([label, value], i) => (
            <View key={i}>
              {i > 0 ? <Separator /> : null}
              <Row style={{ justifyContent: 'space-between', minHeight: 48 }}>
                <Text variant="secondary" color="soft">
                  {label}
                </Text>
                {typeof value === 'string' ? (
                  <Text
                    variant="secondary"
                    weight="medium"
                    tnum
                    style={{ flexShrink: 1, textAlign: textAlignEnd() }}
                  >
                    {value}
                  </Text>
                ) : (
                  value
                )}
              </Row>
            </View>
          ))}
        </Card>
      ) : (
        <Skeleton height={140} radius={12} />
      )}

      {d && d.cheques.length > 0 ? (
        <View>
          <SectionTitle>{tr('dispute_cheques')}</SectionTitle>
          <Card style={{ paddingHorizontal: 16 }}>
            {d.cheques.map((c, i) => (
              <View key={c.id}>
                {i > 0 ? <Separator /> : null}
                <Link href={{ pathname: '/cheque/[id]', params: { id: c.id } }} asChild>
                  <Pressable accessibilityRole="button" style={{ paddingVertical: 12, gap: 4 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text weight="medium" tnum>
                        {tr('dispute_chequeNo')} {ltrIn(lang, c.chequeNo ?? '—')}
                      </Text>
                      <StatusChip status={c.status} />
                    </Row>
                    {/* A long bank name wraps; the amount beside it keeps its width. */}
                    <Row style={{ justifyContent: 'space-between', gap: 8 }}>
                      <Text variant="caption" color="soft" style={{ flexShrink: 1 }}>
                        {tr('dispute_bank')}: {c.bankName ?? '—'}
                      </Text>
                      <Row style={{ gap: 6 }}>
                        <Text variant="caption" color="faint">
                          {tr('dispute_chequeShare')}
                        </Text>
                        <Money fils={c.amountFils} variant="secondary" />
                      </Row>
                    </Row>
                    <Text variant="caption" color="faint" tnum>
                      {tr('dispute_dueDate')}: {date(c.dueDate)}
                      {c.bouncedAt
                        ? ` · ${tr('dispute_bouncedOn')}: ${date(dubaiDay(c.bouncedAt))}`
                        : ''}
                    </Text>
                    {c.bounceReason ? (
                      <Text variant="caption" color="danger">
                        {tr('dispute_bounceReason')}: {isolateIfForeign(c.bounceReason, isRTL)}
                      </Text>
                    ) : null}
                  </Pressable>
                </Link>
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      <View>
        <SectionTitle>{tr('dispute_updates')}</SectionTitle>
        {!d ? (
          <Skeleton height={96} radius={12} />
        ) : d.updates.length === 0 ? (
          <EmptyState title={tr('dispute_updates_empty')} />
        ) : (
          <Card style={{ paddingHorizontal: 16 }}>
            {d.updates.map((u, i) => (
              <View key={u.id}>
                {i > 0 ? <Separator /> : null}
                <View style={{ paddingVertical: 12, gap: 4 }}>
                  <FreeText>{u.note}</FreeText>
                  <DateText date={dubaiDay(u.at)} variant="caption" color="faint" />
                </View>
              </View>
            ))}
          </Card>
        )}
      </View>
      <AskVamar type="dispute" id={id} label={d?.caseNo} />
    </ScrollView>
  );
}
