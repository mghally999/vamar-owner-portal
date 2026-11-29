import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';
import { Button, Text } from '@/ui';
import { Logo } from '@/ui/logo';

const UAE_MOBILE = /^\+9715\d{8}$/;

/** How long "Send code" waits for Firebase: longer on the web, where a challenge may be solved. */
const SEND_TIMEOUT_MS = Platform.OS === 'web' ? 30_000 : 20_000;

/** Phone entry: +971 by default; the number is normalised to E.164 before Firebase. */
export default function PhoneScreen() {
  const t = useTheme();
  const { t: tr } = useI18n();
  const auth = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [local, setLocal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const e164 = normalise(local);
  // UAE mobiles: 9 digits after +971, starting with 5 (a leading 0 is dropped by normalise).
  // Valid E.164 by construction, so the shared zod schema is not needed (nor bundled).
  const valid = UAE_MOBILE.test(e164);

  async function submit() {
    if (!valid) {
      setError(tr('phone_invalid'));
      return;
    }
    setBusy(true);
    setError(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Firebase can leave the request unanswered (a stuck call, or a web challenge left open).
      // Past the limit the owner can try again; a late answer does not open the code screen, and
      // a newer request's verification is the one kept (src/lib/auth.tsx).
      await Promise.race([
        auth.sendCode(e164),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('send timed out'));
          }, SEND_TIMEOUT_MS);
        }),
      ]);
      router.push({ pathname: '/(auth)/otp', params: { phone: e164 } });
    } catch {
      setError(tr('phone_sendFailed'));
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{
        flex: 1,
        paddingTop: insets.top + 48,
        paddingHorizontal: 16,
        paddingBottom: insets.bottom + 16,
        gap: 24,
      }}
    >
      <View style={{ alignItems: 'flex-start', gap: 16 }}>
        <Logo variant="full" width={140} color={t.scheme === 'dark' ? '#c4c6be' : '#25323a'} />
        <View style={{ gap: 4 }}>
          <Text variant="title" weight="semibold">
            {tr('phone_title')}
          </Text>
          <Text variant="secondary" color="soft">
            {tr('phone_subtitle')}
          </Text>
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <Text variant="caption" weight="medium" color="soft">
          {tr('phone_label')}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, direction: 'ltr' }}>
          <View
            style={{
              height: 52,
              paddingHorizontal: 14,
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: t.colors.borderStrong,
              borderRadius: t.radius.md,
              backgroundColor: t.colors.bgElevated,
            }}
          >
            <Text weight="medium" tnum>
              +971
            </Text>
          </View>
          <TextInput
            maxFontSizeMultiplier={1.3}
            accessibilityLabel={tr('phone_label')}
            value={local}
            onChangeText={(v) => {
              setLocal(v.replace(/[^\d+]/g, ''));
              // The message was about the number as it was; it goes once the owner edits it.
              setError(null);
            }}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            placeholder="50 123 4567"
            placeholderTextColor={t.colors.inkFaint}
            autoFocus
            onSubmitEditing={() => void submit()}
            style={{
              flex: 1,
              height: 52,
              paddingHorizontal: 14,
              borderWidth: 1,
              borderColor: error ? t.colors.danger : t.colors.borderStrong,
              borderRadius: t.radius.md,
              backgroundColor: t.colors.bgElevated,
              color: t.colors.ink,
              fontFamily: fonts.regular,
              fontSize: 17,
              fontVariant: ['tabular-nums'],
              textAlign: 'left',
            }}
          />
        </View>
        {error ? (
          <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
      </View>

      <Button
        title={tr('phone_continue')}
        onPress={() => void submit()}
        loading={busy}
        disabled={!valid}
      />
    </KeyboardAvoidingView>
  );
}

function normalise(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (input.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('971')) return `+${digits}`;
  if (digits.startsWith('0')) return `+971${digits.slice(1)}`;
  return `+971${digits}`;
}
