import { Link } from 'expo-router';
import { shownVersion } from '@/lib/version';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, Switch, View } from 'react-native';
import { todayInDubai } from '@/lib/shared';
import { API_BASE } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dubaiDay } from '@/lib/dubai-day';
import { useI18n } from '@/lib/i18n';
import { approvalText } from '@/lib/approval-messages';
import { useThreads } from '@/lib/message-queries';
import { useMessageText } from '@/lib/message-text';
import { lastPushState, notificationsEnabled, setNotifications, type PushState } from '@/lib/push';
import {
  useDevices,
  useMe,
  useRequestDeletion,
  useRevokeOtherDevices,
  useSetLang,
} from '@/lib/queries';
import { groupIban, present } from '@/lib/profile';
import type { OwnerProfile } from '@/lib/types';
import { FreeText } from '@/ui/free-text';
import { Icon } from '@/ui/icon';
import { closeStatementTab, openStatementTab, periodLabel, shareStatement } from '@/lib/statement';
import { THEME_NAMES } from '@vamar/tokens';
import { useTheme, useThemeChoice } from '@/lib/theme';
import type { MessageKey } from '@/lib/messages';
import { fetchAllPages } from '@/lib/statement-period';
import {
  Button,
  Card,
  ErrorState,
  Row,
  SectionTitle,
  Separator,
  Skeleton,
  Text,
  layout,
  textAlignEnd,
} from '@/ui';
import { YearStatementPicker } from '@/ui/year-statement';

/** How long a language switch waits for the server to save the new language before reloading. */
const LANG_SAVE_WAIT_MS = 3000;

/** Resolves when `p` settles or after `ms`, whichever comes first. */
function withinMs(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void p.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** A device without a model name is named by its platform; an unknown one is shown as it came. */
const PLATFORM_LABEL: Partial<Record<string, MessageKey>> = {
  ios: 'device_ios',
  android: 'device_android',
  web: 'device_web',
};

export default function SettingsScreen() {
  const t = useTheme();
  const themeChoice = useThemeChoice();
  const { t: tr, lang, switchLang, date } = useI18n();
  const auth = useAuth();
  const devices = useDevices();
  const revoke = useRevokeOtherDevices();
  const del = useRequestDeletion();
  const setLang = useSetLang();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [notify, setNotify] = useState(true);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [busyStatement, setBusyStatement] = useState(false);
  const [statementError, setStatementError] = useState(false);
  const tm = useMessageText();
  const platformName = (platform: string) => {
    const key = PLATFORM_LABEL[platform];
    return key ? tr(key) : platform;
  };
  const threads = useThreads();
  const unreadThreads = threads.data?.unreadThreads ?? 0;

  useEffect(() => {
    void notificationsEnabled().then(setNotify);
    void lastPushState().then(setPushState);
  }, []);

  /** This month's cheques; the yearly statement has its own picker below. */
  async function monthStatement() {
    // Before anything is awaited: on the web the statement's tab must open during the tap.
    const tab = openStatementTab();
    setBusyStatement(true);
    setStatementError(false);
    try {
      const today = todayInDubai();
      // Every page: a month with more cheques than one page holds still lists all of them.
      const page = await fetchAllPages('/api/owner/cheques', { month: today.slice(0, 7) });
      const ownerName = auth.owner ? (lang === 'ar' ? auth.owner.nameAr : auth.owner.nameEn) : '';
      await shareStatement(
        {
          ownerName,
          periodLabel: periodLabel('month', today, lang),
          cheques: page.items,
          lang,
          generatedOn: today,
        },
        tab,
      );
    } catch {
      closeStatementTab(tab);
      setStatementError(true);
    } finally {
      setBusyStatement(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={layout.screen}>
      <View style={{ paddingVertical: 8, gap: 2 }}>
        <Text variant="title" weight="semibold">
          {auth.owner ? (lang === 'ar' ? auth.owner.nameAr : auth.owner.nameEn) : tr('settings')}
        </Text>
      </View>

      <OwnerDetails />

      <Card style={{ paddingHorizontal: 16 }}>
        <Row style={{ justifyContent: 'space-between', minHeight: 56 }}>
          <Text>{tr('settings_language')}</Text>
          <Row style={{ gap: 8 }}>
            {(['ar', 'en'] as const).map((l) => (
              <Button
                key={l}
                title={l === 'ar' ? 'العربية' : 'English'}
                variant={lang === l ? 'primary' : 'secondary'}
                onPress={() => {
                  if (lang === l) return;
                  // The server's language words the push notifications: the app reloads once the
                  // server has it, or after 3 s at most (offline, a slow server).
                  void withinMs(
                    setLang.mutateAsync(l).catch(() => undefined),
                    LANG_SAVE_WAIT_MS,
                  ).then(() => switchLang(l));
                }}
                style={{ minHeight: 40, paddingHorizontal: 12 }}
              />
            ))}
          </Row>
        </Row>
        <Separator />
        <Row style={{ justifyContent: 'space-between', minHeight: 56 }}>
          <Text>{tr('settings_theme')}</Text>
          <Row style={{ gap: 8 }}>
            {THEME_NAMES.map((name) => (
              <Button
                key={name}
                title={tr(name === 'default' ? 'theme_default' : 'theme_white')}
                variant={themeChoice.name === name ? 'primary' : 'secondary'}
                accessibilityState={{ selected: themeChoice.name === name }}
                onPress={() => {
                  void themeChoice.setName(name);
                }}
                style={{ minHeight: 40, paddingHorizontal: 12 }}
              />
            ))}
          </Row>
        </Row>
        <Separator />
        <Row style={{ justifyContent: 'space-between', minHeight: 56 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text>{tr('settings_notifications')}</Text>
            {pushState === 'unsupported' || (notify && pushState && pushState !== 'registered') ? (
              <Text variant="caption" color="soft">
                {tr(`settings_push_${pushState}`)}
              </Text>
            ) : null}
          </View>
          <Switch
            accessibilityLabel={tr('settings_notifications')}
            value={notify}
            // The web app has no push channel; the line above says so.
            disabled={pushState === 'unsupported'}
            onValueChange={(v) => {
              setNotify(v);
              void setNotifications(v).then(setPushState);
            }}
            trackColor={{ true: t.colors.primary, false: t.colors.borderStrong }}
            thumbColor={t.colors.bgElevated}
          />
        </Row>
        <Separator />
        <Row style={{ justifyContent: 'space-between', minHeight: 56 }}>
          <Text>{tr('settings_biometrics')}</Text>
          <Switch
            accessibilityLabel={tr('settings_biometrics')}
            value={auth.biometricsEnabled}
            disabled={!auth.biometricsAvailable}
            onValueChange={(v) => void auth.setBiometrics(v)}
            trackColor={{ true: t.colors.primary, false: t.colors.borderStrong }}
            thumbColor={t.colors.bgElevated}
          />
        </Row>
      </Card>

      <Card style={{ paddingHorizontal: 16 }}>
        <Link href="/messages" asChild>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              unreadThreads > 0
                ? `${tm('settings_messages')}, ${tm('messages_unread', { n: unreadThreads })}`
                : tm('settings_messages')
            }
          >
            <Row style={{ justifyContent: 'space-between', minHeight: 56, gap: 12 }}>
              <Text>{tm('settings_messages')}</Text>
              {unreadThreads > 0 ? (
                <View
                  style={{
                    backgroundColor: t.colors.primary,
                    borderRadius: t.radius.full,
                    paddingHorizontal: 10,
                    paddingVertical: 3,
                  }}
                >
                  <Text variant="caption" weight="medium" color="onPrimary" tnum>
                    {tm('messages_unread', { n: unreadThreads })}
                  </Text>
                </View>
              ) : null}
            </Row>
          </Pressable>
        </Link>
        <Separator />
        {/* Every approval request, answered ones too: the banners show only those waiting. */}
        <Link href="/repair-approvals" asChild>
          <Pressable accessibilityRole="button">
            <Row style={{ minHeight: 56 }}>
              <Text>{approvalText(lang, 'approvals_title')}</Text>
            </Row>
          </Pressable>
        </Link>
        <Separator />
        <Link href="/documents" asChild>
          <Pressable accessibilityRole="button">
            <Row style={{ minHeight: 56 }}>
              <Text>{tr('documents_title')}</Text>
            </Row>
          </Pressable>
        </Link>
        <Separator />
        <Link href="/contact" asChild>
          <Pressable accessibilityRole="button">
            <Row style={{ minHeight: 56 }}>
              <Text>{tr('contact_title')}</Text>
            </Row>
          </Pressable>
        </Link>
      </Card>

      <View>
        <SectionTitle>{tr('settings_statement')}</SectionTitle>
        <Card style={{ padding: 16, gap: 8 }}>
          <Button
            title={tr('settings_statement_month')}
            variant="secondary"
            loading={busyStatement}
            onPress={() => void monthStatement()}
          />
          {statementError ? (
            <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
              {tr('error_generic')}
            </Text>
          ) : null}
          <Separator />
          <Text weight="medium" style={{ paddingTop: 4 }}>
            {tr('yearStatement_title')}
          </Text>
          <YearStatementPicker />
        </Card>
      </View>

      <View>
        <SectionTitle>{tr('settings_devices')}</SectionTitle>
        {devices.isError ? (
          <ErrorState onRetry={() => void devices.refetch()} />
        ) : (
          <Card style={{ paddingHorizontal: 16 }}>
            {devices.isPending ? (
              <View style={{ paddingVertical: 12, gap: 12 }}>
                <Skeleton height={20} />
                <Skeleton height={20} width="60%" />
              </View>
            ) : null}
            {(devices.data ?? [])
              .filter((d) => !d.revokedAt)
              .map((d, i) => (
                <View key={d.id}>
                  {i > 0 ? <Separator /> : null}
                  <Row style={{ justifyContent: 'space-between', minHeight: 56, gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1}>{d.model || platformName(d.platform)}</Text>
                      {d.current ? (
                        <Text variant="caption" color="soft">
                          {tr('this_device')}
                        </Text>
                      ) : null}
                      {/* Two phones of one model (or two browsers) told apart by their sign-in. */}
                      <Text variant="caption" color="faint" tnum>
                        {tr('device_since', { date: date(dubaiDay(d.firstSeen)) })}
                      </Text>
                    </View>
                    <Text variant="caption" color="faint" tnum>
                      {date(dubaiDay(d.lastSeen))}
                    </Text>
                  </Row>
                </View>
              ))}
            <Separator />
            <View style={{ paddingVertical: 12, gap: 8 }}>
              {/* Asked first, as the deletion request is: a mis-tap signed out another phone. */}
              {confirmRevoke ? (
                <>
                  <Text variant="secondary" color="soft">
                    {tr('settings_signOutOthers_confirm_body')}
                  </Text>
                  <Row style={{ gap: 8 }}>
                    <Button
                      title={tr('settings_signOutOthers_confirm')}
                      variant="danger"
                      loading={revoke.isPending}
                      onPress={() => {
                        revoke.mutate(undefined, {
                          onSuccess: () => {
                            setConfirmRevoke(false);
                          },
                        });
                      }}
                      style={{ flex: 1 }}
                    />
                    <Button
                      title={tr('cancel')}
                      variant="ghost"
                      onPress={() => {
                        setConfirmRevoke(false);
                      }}
                    />
                  </Row>
                </>
              ) : (
                <Button
                  title={tr('settings_signOutOthers')}
                  variant="secondary"
                  onPress={() => {
                    setConfirmRevoke(true);
                  }}
                />
              )}
              {revoke.isError ? (
                <Text
                  variant="caption"
                  color="danger"
                  accessibilityLiveRegion="polite"
                  style={{ paddingTop: 8 }}
                >
                  {tr('settings_signOutOthers_failed')}
                </Text>
              ) : null}
            </View>
          </Card>
        )}
      </View>

      <Card style={{ paddingHorizontal: 16 }}>
        <View style={{ paddingVertical: 12, gap: 8 }}>
          <Button
            title={tr('settings_privacy')}
            variant="ghost"
            onPress={() => void Linking.openURL(`${API_BASE}/privacy${lang === 'en' ? '#en' : ''}`)}
          />
          <Button
            title={tr('settings_signOut')}
            variant="secondary"
            onPress={() => void auth.signOut()}
          />
        </View>
      </Card>

      <Card style={{ padding: 16, gap: 8, borderColor: t.colors.danger }}>
        <Text weight="medium">{tr('settings_delete')}</Text>
        <Text variant="secondary" color="soft">
          {tr('settings_delete_body')}
        </Text>
        {confirmDelete ? (
          <Row style={{ gap: 8 }}>
            <Button
              title={tr('settings_delete_confirm')}
              variant="danger"
              loading={del.isPending}
              onPress={() => {
                del.mutate('', { onSuccess: () => void auth.signOut() });
              }}
              style={{ flex: 1 }}
            />
            <Button
              title={tr('cancel')}
              variant="ghost"
              onPress={() => {
                setConfirmDelete(false);
              }}
            />
          </Row>
        ) : null}
        {confirmDelete && del.isError ? (
          <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
            {tr('error_generic')}
          </Text>
        ) : null}
        {confirmDelete ? null : (
          <Button
            title={tr('settings_delete')}
            variant="danger"
            onPress={() => {
              setConfirmDelete(true);
            }}
          />
        )}
      </Card>

      <Text variant="caption" color="faint" style={{ textAlign: 'center' }}>
        {tr('settings_about')} · {tr('settings_version', { v: shownVersion() })}
      </Text>
    </ScrollView>
  );
}

type DetailKind = 'number' | 'text' | 'free';

/**
 * The owner's own record as Vamar keeps it: contact, identity and bank details, read only. A line
 * Vamar has not filled in is left out. Numbers (phone, IDs, IBAN) are laid out left to right by
 * style and can be copied, with no direction characters carried along into a bank form.
 */
function OwnerDetails() {
  const t = useTheme();
  const { t: tr, isRTL } = useI18n();
  const me = useMe();
  const p: OwnerProfile | undefined = me.data;
  const lines: [MessageKey, string | null | undefined, DetailKind][] = p
    ? [
        ['profile_mobile', p.phoneE164, 'number'],
        ['profile_altPhone', p.altPhone, 'number'],
        ['profile_email', p.email, 'number'],
        ['profile_emiratesId', p.emiratesId, 'number'],
        ['profile_passport', p.passportNo, 'number'],
        ['profile_nationality', p.nationality, 'text'],
        ['profile_address', p.address, 'free'],
        ['profile_bankName', p.bankName, 'text'],
        ['profile_accountName', p.bankAccountName, 'text'],
        ['profile_iban', present(p.iban) ? groupIban(p.iban) : null, 'number'],
        ['profile_accountNo', p.bankAccountNo, 'number'],
      ]
    : [];
  const shown = lines.filter((l): l is [MessageKey, string, DetailKind] => present(l[1]));
  return (
    <View testID="owner-details">
      <SectionTitle>{tr('profile_title')}</SectionTitle>
      <Card style={{ paddingHorizontal: 16 }}>
        {me.isPending ? (
          <View style={{ paddingVertical: 12, gap: 12 }}>
            <Skeleton height={20} />
            <Skeleton height={20} width="70%" />
          </View>
        ) : me.isError && !p ? (
          <View style={{ paddingVertical: 12, gap: 8 }}>
            <Text variant="secondary" color="danger">
              {tr('profile_error')}
            </Text>
            <Button title={tr('retry')} variant="secondary" onPress={() => void me.refetch()} />
          </View>
        ) : (
          shown.map(([label, value, kind], i) => (
            <View key={label}>
              {i > 0 ? <Separator /> : null}
              <Row
                style={{
                  justifyContent: 'space-between',
                  minHeight: 48,
                  gap: 12,
                  paddingVertical: 8,
                }}
              >
                <Text variant="secondary" color="soft">
                  {tr(label)}
                </Text>
                {kind === 'free' ? (
                  <FreeText
                    variant="secondary"
                    weight="medium"
                    selectable
                    style={{ flexShrink: 1 }}
                  >
                    {value}
                  </FreeText>
                ) : (
                  <Text
                    variant="secondary"
                    weight="medium"
                    tnum
                    selectable
                    style={[
                      { flexShrink: 1, textAlign: textAlignEnd() },
                      kind === 'number' ? { writingDirection: 'ltr' } : null,
                    ]}
                  >
                    {value.trim()}
                  </Text>
                )}
              </Row>
            </View>
          ))
        )}
        {shown.length > 0 ? <Separator /> : null}
        <Link href="/contact" asChild>
          <Pressable accessibilityRole="link" testID="profile-changes">
            <Row style={{ minHeight: 56, gap: 8, paddingVertical: 8 }}>
              <Text variant="secondary" color="soft" style={{ flex: 1 }}>
                {tr('profile_changes')}
              </Text>
              <Text variant="secondary" weight="medium" color="primary">
                {tr('contact_title')}
              </Text>
              <Icon name="chevronRow" color={t.colors.primary} flip={!isRTL} />
            </Row>
          </Pressable>
        </Link>
      </Card>
    </View>
  );
}
