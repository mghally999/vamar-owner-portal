/**
 * Under a paged list whose next page failed: the rows already shown stay, and this says the rest
 * could not be loaded, with a retry for that page only.
 */
import { View } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { Button, Text } from './index';

export function LoadMoreError({
  query,
}: {
  query: { isFetchNextPageError: boolean; fetchNextPage: () => Promise<unknown> };
}) {
  const { t } = useI18n();
  if (!query.isFetchNextPageError) return null;
  return (
    <View style={{ paddingVertical: 12, gap: 8, alignItems: 'flex-start' }}>
      <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
        {t('loadMore_failed')}
      </Text>
      <Button title={t('retry')} variant="secondary" onPress={() => void query.fetchNextPage()} />
    </View>
  );
}
