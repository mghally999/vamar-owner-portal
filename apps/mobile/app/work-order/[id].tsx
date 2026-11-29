import { Link, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { WORK_ORDER_STATUS_LABEL } from '@/lib/shared';
import { attachmentUrl, isImage } from '@/lib/attachments';
import { dubaiDay } from '@/lib/dubai-day';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { useWorkOrder } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { WorkOrderApprovalCard } from '@/ui/approval-link';
import { Card, Chip, Money, Row, SectionTitle, Separator, Skeleton, Text, layout } from '@/ui';
import { AskVamar } from '@/ui/ask-vamar';
import { AttachmentButton, AttachmentImage } from '@/ui/attachment';
import { QueryErrorState } from '@/ui/query-error';
import { FreeText } from '@/ui/free-text';
import { ImageViewer } from '@/ui/image-viewer';
import { ltrIn } from '@/lib/bidi';

/** One maintenance job: status, dates, contractor, the before and after photos and the invoice. */
export default function WorkOrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const { t: tr, pick, date, lang } = useI18n();
  const q = useWorkOrder(id);
  const w = q.data;
  const [viewing, setViewing] = useState<{ uri: string; label: string } | null>(null);
  if (q.isError && !q.data)
    return <QueryErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const rows: [string, string][] = w
    ? [
        [tr('workOrder_reported'), date(w.reportedOn)],
        [tr('workOrder_scheduled'), w.scheduledFor ? date(w.scheduledFor) : '—'],
        [tr('workOrder_completed'), w.completedAt ? date(dubaiDay(w.completedAt)) : '—'],
        [tr('workOrder_vendor'), w.vendorName ?? '—'],
        [tr('workOrder_priority'), tr(`workOrder_priorityValue_${w.priority}` as MessageKey)],
      ]
    : [];

  return (
    <ScrollView contentContainerStyle={layout.screen}>
      <View style={{ gap: 6, paddingVertical: 8 }}>
        {w ? (
          <>
            <Chip label={WORK_ORDER_STATUS_LABEL[w.status][lang]} />
            <Text variant="title" weight="semibold">
              {pick(w.titleAr, w.titleEn)}
            </Text>
            <Text variant="secondary" color="soft">
              {pick(w.buildingNameAr, w.buildingNameEn)}
              {w.unitNo ? ` ${ltrIn(lang, w.unitNo)}` : ''}
            </Text>
            {w.description ? <FreeText variant="secondary">{w.description}</FreeText> : null}
          </>
        ) : (
          <>
            <Skeleton width={120} height={20} />
            <Skeleton width={240} height={28} />
          </>
        )}
      </View>

      {id ? <WorkOrderApprovalCard workOrderId={id} /> : null}

      {!w ? (
        <Skeleton height={160} radius={12} />
      ) : (
        <Card style={{ paddingHorizontal: 16 }}>
          {rows.map(([label, value], i) => (
            <View key={label}>
              {i > 0 ? <Separator /> : null}
              <Row style={{ justifyContent: 'space-between', minHeight: 48, gap: 12 }}>
                <Text variant="secondary" color="soft">
                  {label}
                </Text>
                <Text variant="secondary" weight="medium" tnum style={{ flexShrink: 1 }}>
                  {value}
                </Text>
              </Row>
            </View>
          ))}
          {w.expenseId ? (
            <>
              <Separator />
              <Link href={{ pathname: '/expense/[id]', params: { id: w.expenseId } }} asChild>
                <Pressable accessibilityRole="button">
                  <Row style={{ justifyContent: 'space-between', minHeight: 48, gap: 12 }}>
                    <Text variant="secondary" color="soft">
                      {tr('workOrder_cost')}
                    </Text>
                    <Money fils={w.expenseTotalFils} variant="secondary" color="primary" />
                  </Row>
                </Pressable>
              </Link>
            </>
          ) : null}
        </Card>
      )}

      <View>
        <SectionTitle>{tr('workOrder_photos')}</SectionTitle>
        {!w ? (
          <Skeleton height={160} radius={12} />
        ) : w.attachments.length === 0 ? (
          <Card style={{ padding: 16 }}>
            <Text variant="secondary" color="soft">
              {tr('workOrder_noPhotos')}
            </Text>
          </Card>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {w.attachments.map((a, i) => {
              // A photo is "Photo 1", "Photo 2" (its stored name, "ac-before.jpg", says nothing
              // to an owner) and opens full screen, as an invoice does; a document keeps its name.
              const photo = isImage(a);
              const caption = photo ? tr('workOrder_photo', { n: i + 1 }) : a.fileName;
              return (
                <View key={a.id} style={{ width: '48%', flexGrow: 1, gap: 4 }}>
                  {photo ? (
                    <Pressable
                      accessibilityRole="imagebutton"
                      accessibilityLabel={caption}
                      onPress={() => {
                        setViewing({ uri: attachmentUrl(a.id), label: caption });
                      }}
                    >
                      <AttachmentImage
                        decorative
                        file={a}
                        style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: t.radius.md }}
                      />
                    </Pressable>
                  ) : (
                    <AttachmentButton file={a} title={tr('file_open')} />
                  )}
                  <Text variant="caption" color="faint" numberOfLines={1}>
                    {caption}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>
      <ImageViewer
        uri={viewing?.uri ?? null}
        label={viewing?.label ?? ''}
        onClose={() => {
          setViewing(null);
        }}
      />
      <AskVamar type="work_order" id={id} label={w ? pick(w.titleAr, w.titleEn) : null} />
    </ScrollView>
  );
}
