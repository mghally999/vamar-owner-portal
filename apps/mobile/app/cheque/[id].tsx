import { Link, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { sharePct } from '@/lib/shared';
import { API_BASE } from '@/lib/api';
import { attachmentUrl, isImage, type AttachmentFile } from '@/lib/attachments';
import { dubaiDay } from '@/lib/dubai-day';
import { useI18n } from '@/lib/i18n';
import { useCheque } from '@/lib/queries';
import type { ChequeDetail } from '@/lib/types';
import { useTheme } from '@/lib/theme';
import { AskVamar } from '@/ui/ask-vamar';
import { AttachmentImage } from '@/ui/attachment';
import { AuthImage } from '@/ui/auth-image';
import { FileRow, useFileAction } from '@/ui/file-row';
import { ImageViewer } from '@/ui/image-viewer';
import { Icon } from '@/ui/icon';
import {
  Button,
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
  const [zoom, setZoom] = useState<{ uri: string; label: string } | null>(null);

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

      {c ? <ContractCard cheque={c} /> : null}

      {c?.hasImage && !imageDrawable(c.imageMime) ? (
        <View>
          <SectionTitle>{tr('cheque_image')}</SectionTitle>
          <Card style={{ paddingHorizontal: 16 }}>
            <FileRow
              file={chequeImageFile(c)}
              details={tr('cheque_image')}
              testID="cheque-image-file"
            />
          </Card>
        </View>
      ) : null}

      {c?.hasImage && imageDrawable(c.imageMime) ? (
        <View>
          <SectionTitle>{tr('cheque_image')}</SectionTitle>
          <View style={{ gap: 8 }}>
            <Pressable
              accessibilityRole="imagebutton"
              onPress={() => {
                setZoom({ uri: chequeImageUrl(c.id), label: tr('cheque_image') });
              }}
            >
              <AuthImage
                uri={chequeImageUrl(c.id)}
                accessibilityLabel={tr('cheque_image')}
                style={{ width: '100%', aspectRatio: 2.2, borderRadius: t.radius.md }}
                contentFit="contain"
              />
            </Pressable>
            <DownloadButton file={chequeImageFile(c)} />
          </View>
        </View>
      ) : null}

      {c?.files && c.files.length > 0 ? (
        <View testID="cheque-files">
          <SectionTitle>{tr('cheque_files')}</SectionTitle>
          <View style={{ gap: 12 }}>
            {c.files.map((f) =>
              isImage(f) ? (
                <View key={f.id} style={{ gap: 8 }}>
                  <Pressable
                    accessibilityRole="imagebutton"
                    accessibilityLabel={f.fileName || tr('cheque_files')}
                    onPress={() => {
                      setZoom({ uri: attachmentUrl(f.id), label: f.fileName });
                    }}
                  >
                    <AttachmentImage
                      decorative
                      file={f}
                      style={{ width: '100%', aspectRatio: 1.6, borderRadius: t.radius.md }}
                    />
                  </Pressable>
                  <DownloadButton file={f} />
                </View>
              ) : (
                <Card key={f.id} style={{ paddingHorizontal: 16 }}>
                  <FileRow
                    file={f}
                    details={date(dubaiDay(f.createdAt))}
                    testID={`cheque-file-${f.id}`}
                  />
                </Card>
              ),
            )}
          </View>
        </View>
      ) : null}

      <ImageViewer
        uri={zoom?.uri ?? null}
        label={zoom?.label ?? tr('cheque_image')}
        onClose={() => {
          setZoom(null);
        }}
      />
      <AskVamar
        type="cheque"
        id={id}
        label={c ? (c.chequeNo ?? `${pick(c.buildingNameAr, c.buildingNameEn)} ${c.unitNo}`) : null}
      />
    </ScrollView>
  );
}

function chequeImageUrl(id: string): string {
  return `${API_BASE}/api/owner/cheques/${id}/image`;
}

/** Photos the app draws; a PDF (or a type it cannot draw) is offered as a file. Unknown (an older
 *  image without a file row) is drawn, as before. */
function imageDrawable(mime: string | null | undefined): boolean {
  return mime === null || mime === undefined || /^image\/(jpeg|png|webp)$/.test(mime);
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

/** The cheque's own image as a file to open or download, named by its real type. */
function chequeImageFile(c: { id: string; chequeNo: string | null; imageMime?: string | null }) {
  const mime = c.imageMime ?? 'image/jpeg';
  return {
    id: `cheque-${c.id}`,
    fileName: `cheque-${(c.chequeNo ?? c.id).replace(/[^\w-]+/g, '-')}.${IMAGE_EXTENSIONS[mime] ?? 'jpg'}`,
    mime,
    url: chequeImageUrl(c.id),
  };
}

/** The lease the cheque pays for: its tenant and its dates (when the API gives them). */
function ContractCard({ cheque: c }: { cheque: ChequeDetail }) {
  const { t: tr, date, lang } = useI18n();
  const rows: [string, string][] = [
    ...(c.tenantName
      ? ([[tr('cheque_tenant'), ltrIn(lang, c.tenantName)]] as [string, string][])
      : []),
    ...(c.contractStartDate
      ? ([[tr('cheque_contractStart'), date(c.contractStartDate)]] as [string, string][])
      : []),
    ...(c.contractEndDate
      ? ([[tr('cheque_contractEnd'), date(c.contractEndDate)]] as [string, string][])
      : []),
  ];
  if (rows.length === 0) return null;
  return (
    <View testID="cheque-contract">
      <SectionTitle>{tr('cheque_contract')}</SectionTitle>
      <Card style={{ paddingHorizontal: 16 }}>
        {rows.map(([label, value], i) => (
          <View key={label}>
            {i > 0 ? <Separator /> : null}
            <Row style={{ justifyContent: 'space-between', minHeight: 48, gap: 12 }}>
              <Text variant="secondary" color="soft">
                {label}
              </Text>
              <Text
                variant="secondary"
                weight="medium"
                tnum
                style={{ flexShrink: 1, textAlign: textAlignEnd() }}
              >
                {value}
              </Text>
            </Row>
          </View>
        ))}
      </Card>
    </View>
  );
}

/** Keeps a photo of the cheque: the share sheet on the phone, the browser's downloads on the web. */
function DownloadButton({ file }: { file: AttachmentFile }) {
  const { t: tr } = useI18n();
  const { busy, failed, run } = useFileAction(file);
  return (
    <View style={{ gap: 4 }}>
      <Button
        title={tr('file_download')}
        variant="secondary"
        loading={busy === 'download'}
        onPress={() => {
          run('download');
        }}
      />
      {failed ? (
        <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
          {tr(failed)}
        </Text>
      ) : null}
    </View>
  );
}
