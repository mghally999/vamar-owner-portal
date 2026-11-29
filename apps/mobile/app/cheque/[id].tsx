import { Link, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { sharePct } from '@/lib/shared';
import { API_BASE } from '@/lib/api';
import { dubaiDay } from '@/lib/dubai-day';
import { useI18n } from '@/lib/i18n';
import { useCheque } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { AskVamar } from '@/ui/ask-vamar';
import { AuthImage } from '@/ui/auth-image';
import { Icon } from '@/ui/icon';
import {
  Card,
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
import { QueryErrorState } from '@/ui/query-error';
import { isolateIfForeign } from '@/lib/bidi';
import { ltrIn, percentText } from '@/lib/bidi';

export default function ChequeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const { t: tr, pick, date, isRTL, lang } = useI18n();
  const q = useCheque(id);
  const c = q.data;

  if (q.isError && !q.data)
    return <QueryErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ScrollView contentContainerStyle={layout.screen}>
      <View style={{ gap: 6, paddingVertical: 8 }}>
        <Text variant="caption" weight="medium" color="soft">
          {c?.shared
            ? tr('cheque_yourShare', { pct: percentText(sharePct(c.shareBp), lang) })
            : tr('cheque_detail')}
        </Text>
        {c ? (
          <Money fils={c.amountFils} variant="hero" weight="semibold" color="primary" />
        ) : (
          <Skeleton width={220} height={40} />
        )}
        {c ? <StatusChip status={c.status} /> : null}
        {c?.bounceReason ? (
          <Text variant="secondary" color="danger">
            {tr('cheque_bounceReason')}: {isolateIfForeign(c.bounceReason, isRTL)}
          </Text>
        ) : null}
      </View>

      {!c ? (
        <Skeleton height={160} radius={12} />
      ) : (
        <Card style={{ paddingHorizontal: 16 }}>
          {(
            [
              [tr('cheque_due'), date(c.dueDate)],
              [tr('cheque_no'), ltrIn(lang, c.chequeNo ?? '—')],
              [tr('cheque_bank'), c.bankName ?? '—'],
              [
                tr('cheque_unit'),
                `${pick(c.buildingNameAr, c.buildingNameEn)} ${ltrIn(lang, c.unitNo)}`,
                // A seller's past cheque: the unit screen is for its current owners only.
                c.unitOpen !== false
                  ? { pathname: '/unit/[id]', params: { id: c.unitId } }
                  : undefined,
              ],
              [tr('cheque_tenant'), c.tenantName],
              ...(c.replacedByChequeId
                ? [
                    [
                      tr('cheque_replacedBy'),
                      tr('cheque_openLinked'),
                      { pathname: '/cheque/[id]', params: { id: c.replacedByChequeId } },
                    ] as const,
                  ]
                : []),
              ...(c.replacesChequeId
                ? [
                    [
                      tr('cheque_replaces'),
                      tr('cheque_openLinked'),
                      { pathname: '/cheque/[id]', params: { id: c.replacesChequeId } },
                    ] as const,
                  ]
                : []),
            ] as [string, string, { pathname: string; params: { id: string } }?][]
          ).map(([label, value, href], i) => {
            const row = (
              <Row style={{ justifyContent: 'space-between', minHeight: 48, gap: 12 }}>
                <Text variant="secondary" color="soft">
                  {label}
                </Text>
                <Row style={{ flexShrink: 1, gap: 4 }}>
                  <Text
                    variant="secondary"
                    weight="medium"
                    color={href ? 'primary' : 'ink'}
                    tnum
                    style={{ flexShrink: 1, textAlign: textAlignEnd() }}
                  >
                    {value}
                  </Text>
                  {/* A link looks like the app's other links: a row with a chevron. */}
                  {href ? (
                    <View testID="link-chevron">
                      <Icon name="chevronRow" color={t.colors.primary} flip={!isRTL} />
                    </View>
                  ) : null}
                </Row>
              </Row>
            );
            return (
              <View key={label}>
                {i > 0 ? <Separator /> : null}
                {href ? (
                  <Link href={href} asChild>
                    <Pressable accessibilityRole="button">{row}</Pressable>
                  </Link>
                ) : (
                  row
                )}
              </View>
            );
          })}
        </Card>
      )}

      <View>
        <SectionTitle>{tr('cheque_timeline')}</SectionTitle>
        {!c ? (
          <Skeleton height={96} radius={12} />
        ) : c.timeline.length === 0 ? (
          <EmptyState title={tr('cheque_timeline_empty')} />
        ) : (
          <Card style={{ padding: 16, gap: 12 }}>
            {c.timeline.map((e, i) => (
              <Row key={e.id} style={{ gap: 12 }}>
                <View style={{ alignItems: 'center', width: 12 }}>
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: t.colors.primary,
                    }}
                  />
                  {i < c.timeline.length - 1 ? (
                    <View
                      style={{
                        width: 1,
                        flex: 1,
                        minHeight: 20,
                        backgroundColor: t.colors.border,
                        marginTop: 4,
                      }}
                    />
                  ) : null}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <StatusChip status={e.toStatus} />
                  <Text variant="caption" color="faint" tnum>
                    {date(dubaiDay(e.at))}
                  </Text>
                </View>
              </Row>
            ))}
          </Card>
        )}
      </View>

      {c?.hasImage ? (
        <View>
          <SectionTitle>{tr('cheque_image')}</SectionTitle>
          <AuthImage
            uri={`${API_BASE}/api/owner/cheques/${c.id}/image`}
            accessibilityLabel={tr('cheque_image')}
            style={{ width: '100%', aspectRatio: 2.2, borderRadius: t.radius.md }}
            contentFit="contain"
          />
        </View>
      ) : null}
      <AskVamar
        type="cheque"
        id={id}
        label={c ? (c.chequeNo ?? `${pick(c.buildingNameAr, c.buildingNameEn)} ${c.unitNo}`) : null}
      />
    </ScrollView>
  );
}
