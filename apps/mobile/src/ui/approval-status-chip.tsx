/**
 * An approval request's state as a coloured chip, the same on the list and on the request:
 * waiting looks like a deposited cheque, yes like a cleared one, no like a bounced one, so the
 * meaning reads the same across the app in both themes.
 */
import { View } from 'react-native';
import { REPAIR_APPROVAL_STATUS_LABEL, type RepairApprovalStatus } from '@/lib/shared';
import { useI18n } from '@/lib/i18n';
import { statusColors, useTheme } from '@/lib/theme';
import { Text } from './index';

export function ApprovalStatusChip({
  status,
  label,
}: {
  status: RepairApprovalStatus;
  /** Other words for the same state ("no longer needed" for a pending request). */
  label?: string;
}) {
  const t = useTheme();
  const { lang } = useI18n();
  const key = status === 'pending' ? 'deposited' : status === 'rejected' ? 'bounced' : 'cleared';
  const { fg, bg } = statusColors(t, key);
  return (
    <View
      testID={`approval-chip-${status}`}
      style={{
        backgroundColor: bg,
        borderRadius: t.radius.full,
        paddingHorizontal: 12,
        height: 27,
        justifyContent: 'center',
        alignSelf: 'flex-start',
      }}
    >
      <Text variant="caption" weight="medium" style={{ color: fg }}>
        {label ?? REPAIR_APPROVAL_STATUS_LABEL[status][lang]}
      </Text>
    </View>
  );
}
