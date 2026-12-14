import { RefreshControl, ScrollView, View } from 'react-native';
import { ltrIn } from '@/lib/bidi';
import { documentKindKey, documentLabel, documentSourceKey, groupDocuments } from '@/lib/documents';
import { dubaiDay } from '@/lib/dubai-day';
import { useI18n } from '@/lib/i18n';
import { useDocuments } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import type { DocumentItem } from '@/lib/types';
import {
  Card,
  EmptyState,
  ErrorState,
  SectionTitle,
  Separator,
  Skeleton,
  Text,
  layout,
} from '@/ui';
import { FileRow } from '@/ui/file-row';

/**
 * My documents: every file Vamar keeps for the owner, grouped by where it belongs (their own
 * papers, contracts, cheques, units). A tap opens a file, Download keeps it.
 */
export default function DocumentsScreen() {
  const t = useTheme();
  const { t: tr, pick, date, lang } = useI18n();
  const q = useDocuments();

  const details = (d: DocumentItem) =>
    [
      tr(documentKindKey(d.docKind)),
      d.unitNo
        ? `${pick(d.buildingNameAr ?? '', d.buildingNameEn ?? '')} ${ltrIn(lang, d.unitNo)}`.trim()
        : null,
      documentLabel(d, date, (s) => ltrIn(lang, s)),
      date(dubaiDay(d.createdAt)),
    ]
      .filter((p): p is string => !!p)
      .join(' · ');

  if (q.isPending)
    return (
      <View style={{ padding: 20, gap: 12 }}>
        <Skeleton height={20} width="40%" />
        <Skeleton height={140} radius={12} />
        <Skeleton height={20} width="40%" />
        <Skeleton height={96} radius={12} />
      </View>
    );
  if (q.isError && !q.data)
    return (
      <View style={{ padding: 20 }}>
        <ErrorState onRetry={() => void q.refetch()} />
      </View>
    );

  const groups = groupDocuments(q.data);
  return (
    <ScrollView
      contentContainerStyle={layout.screen}
      refreshControl={
        <RefreshControl
          refreshing={q.isRefetching}
          onRefresh={() => void q.refetch()}
          tintColor={t.colors.primary}
        />
      }
    >
      <Text variant="secondary" color="soft">
        {tr('documents_body')}
      </Text>
      {groups.length === 0 ? (
        <EmptyState title={tr('documents_empty')} body={tr('documents_empty_body')} />
      ) : (
        groups.map((g) => (
          <View key={g.source} testID={`documents-${g.source}`}>
            <SectionTitle>{tr(documentSourceKey(g.source))}</SectionTitle>
            <Card style={{ paddingHorizontal: 16 }}>
              {g.items.map((d, i) => (
                <View key={d.id}>
                  {i > 0 ? <Separator /> : null}
                  <FileRow file={d} details={details(d)} testID={`document-${d.id}`} />
                </View>
              ))}
            </Card>
          </View>
        ))
      )}
    </ScrollView>
  );
}
