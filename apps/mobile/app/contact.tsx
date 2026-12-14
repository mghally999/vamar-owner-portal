import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useAuth } from '@/lib/auth';
import { ltrIn } from '@/lib/bidi';
import {
  isRequestReason,
  MAX_REQUEST_NOTE_LENGTH,
  REQUEST_REASONS,
  reasonLabel,
  requestBody,
  requestSubject,
  whatsappText,
  whatsappUrl,
  type ContactRequest,
  type RequestReason,
} from '@/lib/contact-request';
import { useI18n } from '@/lib/i18n';
import { useAndroidKeyboardInset } from '@/lib/keyboard';
import { sendErrorKey, useCreateThread } from '@/lib/message-queries';
import { useMessageText, type MessageTextKey } from '@/lib/message-text';
import type { MessageKey } from '@/lib/messages';
import { present } from '@/lib/profile';
import { useMe, useUnits } from '@/lib/queries';
import { fonts, useTheme } from '@/lib/theme';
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
import { FilterChip, FilterChipRow } from '@/ui/filter-chip';
import { FreeText } from '@/ui/free-text';
import { Icon } from '@/ui/icon';

interface Sent {
  threadId: string;
  /** WhatsApp with the request typed in; null when Vamar has no WhatsApp number. */
  whatsapp: string | null;
  whatsappFailed: boolean;
}

/**
 * Contact Vamar: the office's phone, WhatsApp, email and address as the admin set them (a line
 * left empty is not shown), and "Send a request". A request becomes a message thread the Vamar
 * team answers in the app; WhatsApp then opens with the same request, when Vamar has a number.
 * Opened from Settings and Home, and from a vacant unit with the reason and the unit chosen
 * (`?reason=vacant&unitId=...`).
 */
export default function ContactScreen() {
  const params = useLocalSearchParams<{ reason?: string; unitId?: string }>();
  const router = useRouter();
  const t = useTheme();
  const { t: tr, lang, pick, isRTL } = useI18n();
  const tm = useMessageText();
  const auth = useAuth();
  const keyboard = useAndroidKeyboardInset();
  const me = useMe();
  const units = useUnits();
  const create = useCreateThread();
  const settings = me.data?.settings;

  const [reason, setReason] = useState<RequestReason | null>(
    isRequestReason(params.reason) ? params.reason : null,
  );
  const [unitId, setUnitId] = useState<string | null>(params.unitId ?? null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<MessageKey | MessageTextKey | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);

  const unitList = units.data?.items ?? [];
  const unit = unitList.find((u) => u.id === unitId) ?? null;
  // Stored as typed: no direction marks in the thread or in WhatsApp.
  const unitLabel = unit
    ? `${pick(unit.buildingNameAr, unit.buildingNameEn)} ${unit.unitNo}`
    : null;
  const profile = me.data ?? auth.owner;
  const ownerName = profile ? pick(profile.nameAr, profile.nameEn) : '';

  async function send() {
    if (!reason) {
      setError('request_need_reason');
      return;
    }
    const request: ContactRequest = { reason, unitLabel, note, lang };
    setError(null);
    setSending(true);
    let threadId: string;
    try {
      const thread = await create.mutateAsync({
        subject: requestSubject(request),
        body: requestBody(request),
        ...(unitId ? { linkType: 'unit' as const, linkId: unitId } : {}),
      });
      threadId = thread.id;
    } catch (e) {
      setError(sendErrorKey(e));
      setSending(false);
      return;
    }
    // The request is with Vamar now; WhatsApp is a second way for them to see it.
    const whatsapp = whatsappUrl(settings?.contactWhatsapp, whatsappText(request, ownerName));
    let whatsappFailed = false;
    if (whatsapp) {
      try {
        await Linking.openURL(whatsapp);
      } catch {
        whatsappFailed = true;
      }
    }
    setSending(false);
    setSent({ threadId, whatsapp, whatsappFailed });
  }

  const contactLines: { key: string; label: MessageKey; value: string; open?: string }[] = [];
  if (present(settings?.contactPhone))
    contactLines.push({
      key: 'phone',
      label: 'contact_phone',
      value: settings.contactPhone,
      open: `tel:${settings.contactPhone.replace(/[^\d+]/g, '')}`,
    });
  if (present(settings?.contactWhatsapp)) {
    const chat = whatsappUrl(settings.contactWhatsapp);
    contactLines.push({
      key: 'whatsapp',
      label: 'contact_whatsapp',
      value: settings.contactWhatsapp,
      ...(chat ? { open: chat } : {}),
    });
  }
  if (present(settings?.contactEmail))
    contactLines.push({
      key: 'email',
      label: 'contact_email',
      value: settings.contactEmail,
      open: `mailto:${settings.contactEmail.trim()}`,
    });
  if (present(settings?.contactAddress))
    contactLines.push({ key: 'address', label: 'contact_address', value: settings.contactAddress });

  const actionLabel = (key: string, value: string) =>
    key === 'phone'
      ? tr('contact_call', { phone: value })
      : key === 'whatsapp'
        ? tr('contact_chat')
        : tr('contact_write', { email: value });

  return (
    <ScrollView
      contentContainerStyle={[layout.screen, { paddingBottom: 32 + keyboard }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      {me.isPending ? (
        <Skeleton height={140} radius={12} />
      ) : me.isError && !me.data ? (
        <ErrorState onRetry={() => void me.refetch()} />
      ) : contactLines.length === 0 ? (
        <Card style={{ padding: 16 }}>
          <Text variant="secondary" color="soft">
            {tr('contact_none')}
          </Text>
        </Card>
      ) : (
        <Card style={{ paddingHorizontal: 16 }}>
          {contactLines.map((line, i) => {
            const value =
              line.key === 'address' ? (
                <FreeText variant="secondary" weight="medium" selectable style={{ flexShrink: 1 }}>
                  {line.value}
                </FreeText>
              ) : (
                <Text
                  variant="secondary"
                  weight="medium"
                  color="primary"
                  tnum
                  style={{ flexShrink: 1, textAlign: textAlignEnd() }}
                >
                  {ltrIn(lang, line.value.trim())}
                </Text>
              );
            const row = (
              <Row
                style={{
                  justifyContent: 'space-between',
                  minHeight: 52,
                  gap: 12,
                  paddingVertical: 8,
                }}
              >
                <Text variant="secondary" color="soft">
                  {tr(line.label)}
                </Text>
                <Row style={{ flexShrink: 1, gap: 4 }}>
                  {value}
                  {line.open ? (
                    <Icon name="chevronRow" color={t.colors.primary} flip={!isRTL} />
                  ) : null}
                </Row>
              </Row>
            );
            const { open } = line;
            return (
              <View key={line.key} testID={`contact-${line.key}`}>
                {i > 0 ? <Separator /> : null}
                {open ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={actionLabel(line.key, line.value)}
                    onPress={() => void Linking.openURL(open).catch(() => undefined)}
                  >
                    {row}
                  </Pressable>
                ) : (
                  row
                )}
              </View>
            );
          })}
        </Card>
      )}

      <View style={{ gap: 12 }}>
        <View style={{ gap: 4 }}>
          <SectionTitle>{tr('request_title')}</SectionTitle>
          <Text variant="secondary" color="soft">
            {tr('request_hint')}
          </Text>
        </View>

        {sent ? (
          <Card
            testID="request-sent"
            style={{ padding: 16, gap: 10, borderColor: t.colors.primary }}
          >
            <Text weight="medium" accessibilityLiveRegion="polite">
              {tr(sent.whatsappFailed ? 'request_sent_whatsapp_failed' : 'request_sent')}
            </Text>
            <Button
              title={tr('request_open_thread')}
              onPress={() => {
                router.push({ pathname: '/message/[id]', params: { id: sent.threadId } });
              }}
            />
            {/* The phone opened WhatsApp already; the web app may have been refused a new tab
                after the wait for the server, so a tap of its own opens it there. */}
            {sent.whatsapp && (sent.whatsappFailed || Platform.OS === 'web') ? (
              <Button
                title={tr('request_open_whatsapp')}
                variant="secondary"
                onPress={() => {
                  if (sent.whatsapp) void Linking.openURL(sent.whatsapp).catch(() => undefined);
                }}
              />
            ) : null}
            <Button
              title={tr('request_another')}
              variant="ghost"
              onPress={() => {
                setSent(null);
                setNote('');
                setReason(null);
                setUnitId(null);
              }}
            />
          </Card>
        ) : (
          <Card style={{ padding: 16, gap: 14 }}>
            <View style={{ gap: 8 }}>
              <Text variant="secondary" weight="medium">
                {tr('request_reason')}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {REQUEST_REASONS.map((r) => (
                  <FilterChip
                    key={r}
                    label={reasonLabel(r, lang)}
                    active={reason === r}
                    onPress={() => {
                      setReason(r);
                      if (error === 'request_need_reason') setError(null);
                    }}
                  />
                ))}
              </View>
            </View>

            {unitList.length > 0 || unitId ? (
              <View style={{ gap: 8 }}>
                <Text variant="secondary" weight="medium">
                  {tr('request_unit')}
                </Text>
                <FilterChipRow>
                  <FilterChip
                    label={tr('request_unit_none')}
                    active={unitId === null}
                    onPress={() => {
                      setUnitId(null);
                    }}
                  />
                  {unitList.map((u) => (
                    <FilterChip
                      key={u.id}
                      label={`${pick(u.buildingNameAr, u.buildingNameEn)} ${ltrIn(lang, u.unitNo)}`}
                      active={unitId === u.id}
                      onPress={() => {
                        setUnitId(u.id);
                      }}
                    />
                  ))}
                </FilterChipRow>
              </View>
            ) : null}

            <View style={{ gap: 8 }}>
              <Text variant="secondary" weight="medium">
                {tr('request_note')}
              </Text>
              <TextInput
                maxFontSizeMultiplier={1.3}
                accessibilityLabel={tr('request_note')}
                value={note}
                onChangeText={setNote}
                multiline
                maxLength={MAX_REQUEST_NOTE_LENGTH}
                placeholder={tr('request_note_placeholder')}
                placeholderTextColor={t.colors.inkFaint}
                style={{
                  minHeight: 96,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderWidth: 1,
                  borderColor: t.colors.borderStrong,
                  borderRadius: t.radius.md,
                  backgroundColor: t.colors.bgElevated,
                  color: t.colors.ink,
                  fontFamily: fonts.regular,
                  fontSize: 15,
                  textAlignVertical: 'top',
                  writingDirection: note === '' ? (isRTL ? 'rtl' : 'ltr') : 'auto',
                }}
              />
            </View>

            {error ? (
              <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
                {error === 'request_need_reason' ? tr(error) : tm(error as MessageTextKey)}
              </Text>
            ) : null}
            <Button title={tr('request_send')} loading={sending} onPress={() => void send()} />
          </Card>
        )}
      </View>
    </ScrollView>
  );
}
