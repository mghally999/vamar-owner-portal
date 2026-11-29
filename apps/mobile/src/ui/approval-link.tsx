/**
 * Ways into a pending approval request besides the push: a banner over the maintenance list and
 * a card on the job itself. The banner stays hidden when there is nothing to answer; the job shows
 * its answered requests as plain links (Settings lists them all). Nothing shows when the request
 * failed: the job screens must not break over this.
 */
import { Link } from 'expo-router';
import { Pressable } from 'react-native';
import { REPAIR_APPROVAL_STATUS_LABEL } from '@/lib/shared';
import { noLongerNeedsAnswer } from '@/lib/approval-answer';
import { useApprovalText } from '@/lib/approval-messages';
import { useApprovals } from '@/lib/approval-queries';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { Card, Money, Row, Text } from './index';

export function PendingApprovalsBanner() {
  const t = useTheme();
  const ta = useApprovalText();
  const q = useApprovals({ status: 'pending' });
  const open = (q.data ?? []).filter((a) => a.canAnswer);
  if (open.length === 0) return null;
  return (
    <Link href="/repair-approvals" asChild>
      <Pressable accessibilityRole="button" style={{ marginTop: 12 }}>
        <Card style={{ padding: 16, gap: 4, borderColor: t.colors.warning }}>
          <Text weight="semibold" tnum>
            {ta('approvals_banner', { count: open.length })}
          </Text>
          <Text variant="secondary" color="soft">
            {ta('approvals_banner_body')}
          </Text>
        </Card>
      </Pressable>
    </Link>
  );
}

export function WorkOrderApprovalCard({ workOrderId }: { workOrderId: string }) {
  const t = useTheme();
  const ta = useApprovalText();
  const { money, lang } = useI18n();
  const q = useApprovals({ workOrderId });
  const all = q.data ?? [];
  const mine = all.find((a) => a.canAnswer);
  if (!mine) {
    // Answered, approved by silence or no longer needed: still reachable from the job, quietly.
    if (all.length === 0) return null;
    return (
      <Card style={{ paddingHorizontal: 16 }}>
        {all.map((a) => (
          <Link
            key={a.id}
            href={{ pathname: '/repair-approval/[id]', params: { id: a.id } }}
            asChild
          >
            <Pressable accessibilityRole="button">
              <Row style={{ justifyContent: 'space-between', minHeight: 48, gap: 12 }}>
                <Text variant="secondary" style={{ flexShrink: 1 }}>
                  {ta('approval_detail')}
                </Text>
                <Text variant="secondary" color="soft" style={{ flexShrink: 1 }}>
                  {noLongerNeedsAnswer(a)
                    ? ta('approval_not_needed')
                    : REPAIR_APPROVAL_STATUS_LABEL[a.status][lang]}
                </Text>
              </Row>
            </Pressable>
          </Link>
        ))}
      </Card>
    );
  }
  return (
    <Link href={{ pathname: '/repair-approval/[id]', params: { id: mine.id } }} asChild>
      <Pressable accessibilityRole="button">
        <Card style={{ padding: 16, gap: 6, borderColor: t.colors.warning }}>
          <Text weight="semibold">{ta('approval_card_title')}</Text>
          <Row style={{ justifyContent: 'space-between', gap: 12 }}>
            <Text variant="secondary" color="soft" style={{ flexShrink: 1 }}>
              {ta('approval_share')}
            </Text>
            <Money fils={mine.shareFils} variant="secondary" />
          </Row>
          <Text variant="secondary" color="soft" tnum>
            {ta('approval_estimate')}: {money(mine.amountFils)}
          </Text>
          <Text variant="secondary" color="primary" weight="medium">
            {ta('approval_card_open')}
          </Text>
        </Card>
      </Pressable>
    </Link>
  );
}
