/**
 * The error a detail screen shows when its record could not be loaded. A record that is gone (a
 * voided expense, a hidden job, an approval asked again under a new id) gets a plain "no longer
 * available" with a way back, since a retry can only fail again; anything else gets the retry.
 */
import { useRouter } from 'expo-router';
import { isNotFound } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { goBackOr } from '@/lib/navigation';
import { Button, Card, ErrorState, Text } from './index';

export function QueryErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  if (!isNotFound(error)) return <ErrorState onRetry={onRetry} />;
  return (
    <Card style={{ padding: 16, gap: 12, margin: 16 }}>
      <Text weight="medium">{t('gone_title')}</Text>
      <Text variant="secondary" color="soft">
        {t('gone_body')}
      </Text>
      <Button
        title={t('back')}
        variant="secondary"
        onPress={() => {
          // Opened from a notification with nothing behind it: Home instead of a dead back.
          goBackOr(router, '/(tabs)');
        }}
      />
    </Card>
  );
}
