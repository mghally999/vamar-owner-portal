import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack, useRouter } from 'expo-router';
import { Platform, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, type ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { approvalText } from '@/lib/approval-messages';
import { messageText } from '@/lib/message-text';
import { AuthProvider, useAuth } from '@/lib/auth';
import { LangProvider, useI18n } from '@/lib/i18n';
import { PeriodProvider } from '@/lib/period';
import { statusBarStyle } from '@/lib/status-bar';
import { useDubaiToday } from '@/lib/use-dubai-today';
import type { PlainDate } from '@/lib/shared';
import {
  connectFocusManager,
  connectOnlineManager,
  createQueryClient,
  useClearCacheWhenSignedOut,
} from '@/lib/query-client';
import { usePushNavigation, usePushUpdates } from '@/lib/push';
import { canOpenPushes, type PushHref } from '@/lib/push-routes';
import { ThemeProvider, useTheme, useThemeChoice } from '@/lib/theme';
import { LockScreen } from '@/screens/lock';
import { OfflineBanner } from '@/ui/offline-banner';
import { ScreenHeader } from '@/ui/screen-header';
import { UpdateRequired } from '@/screens/update';
import { useUpdateState } from '@/lib/version';

void SplashScreen.preventAutoHideAsync();

// A detail screen opened directly (a push notification, a link, a reload of the web app) gets the
// tabs underneath it, so it has a back button.
export const unstable_settings = { initialRouteName: '(tabs)' };

connectOnlineManager();
connectFocusManager();

/**
 * Stack screens (cheque, unit, dispute, settings) use the same themed header as the tabs, with a
 * back button instead of the settings button, and the offline banner under it.
 */
function stackHeader(title: string) {
  return {
    headerShown: true,
    header: ({ navigation }: { navigation: { canGoBack: () => boolean; goBack: () => void } }) => (
      <View>
        <ScreenHeader
          title={title}
          onBack={
            navigation.canGoBack()
              ? () => {
                  navigation.goBack();
                }
              : undefined
          }
          showSettings={false}
        />
        <OfflineBanner />
      </View>
    ),
  };
}

const queryClient = createQueryClient();

/** Widest the web app gets on a desktop browser; a phone browser is narrower and unaffected. */
const WEB_MAX_WIDTH = 560;

export default function RootLayout() {
  const today = useDubaiToday();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <LangProvider>
          <ThemeProvider>
            <QueryClientProvider client={queryClient}>
              <AuthProvider>
                <OwnerPeriod today={today}>
                  <Root />
                </OwnerPeriod>
              </AuthProvider>
            </QueryClientProvider>
          </ThemeProvider>
        </LangProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** The period of the owner signed in: reset when they sign out or another owner signs in. */
function OwnerPeriod({ children, today }: { children: ReactNode; today: PlainDate }) {
  const auth = useAuth();
  return (
    <PeriodProvider today={today} owner={auth.owner?.id ?? null}>
      {children}
    </PeriodProvider>
  );
}

function Root() {
  const t = useTheme();
  const auth = useAuth();
  const { ready, isRTL, t: tr, lang } = useI18n();
  const themeChoice = useThemeChoice();
  const update = useUpdateState();
  const router = useRouter();
  const [fontsLoaded, fontError] = useFonts({
    'Almarai-Light': require('../../../packages/tokens/assets/fonts/Almarai-Light.ttf'),
    'Almarai-Regular': require('../../../packages/tokens/assets/fonts/Almarai-Regular.ttf'),
    'Almarai-Bold': require('../../../packages/tokens/assets/fonts/Almarai-Bold.ttf'),
    'Almarai-ExtraBold': require('../../../packages/tokens/assets/fonts/Almarai-ExtraBold.ttf'),
  });
  const booted =
    (fontsLoaded || fontError !== null) && ready && themeChoice.ready && auth.stage !== 'loading';
  // A tapped notification opens its screen once the owner is signed in and the stack below is
  // mounted: before that router.push has nowhere to go and the launch tap would be lost.
  const openFromPush = useCallback(
    (href: PushHref) => {
      router.push(href);
    },
    [router],
  );
  usePushNavigation(openFromPush, canOpenPushes(auth.stage, booted));
  useClearCacheWhenSignedOut(queryClient, auth.stage);
  // A notification arriving with the app open refreshes the figures it is about.
  const refreshFromPush = useCallback((keys: string[][]) => {
    for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
  }, []);
  usePushUpdates(refreshFromPush, auth.stage === 'authenticated');

  useEffect(() => {
    if (__DEV__ && !booted) {
      console.info('[boot]', {
        fontsLoaded,
        fontError: fontError?.message ?? null,
        ready,
        stage: auth.stage,
      });
    }
  }, [booted, fontsLoaded, fontError, ready, auth.stage]);

  useEffect(() => {
    if (booted) void SplashScreen.hideAsync();
  }, [booted]);

  if (!booted) return null;

  const web = Platform.OS === 'web';
  const app = (
    <>
      <StatusBar
        style={statusBarStyle({
          signedIn: auth.stage === 'authenticated',
          locked: auth.locked,
          updateRequired: update.kind === 'required',
          colors: t.colors,
        })}
      />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.colors.bg } }}>
        <Stack.Protected guard={auth.stage === 'authenticated'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="cheque/[id]" options={stackHeader(tr('cheque_detail'))} />
          <Stack.Screen name="unit/[id]" options={stackHeader(tr('unit'))} />
          <Stack.Screen name="dispute/[id]" options={stackHeader(tr('dispute_case'))} />
          <Stack.Screen name="settings" options={stackHeader(tr('settings'))} />
          <Stack.Screen name="expense/[id]" options={stackHeader(tr('expense_detail'))} />
          <Stack.Screen name="calendar" options={stackHeader(tr('calendar_title'))} />
          <Stack.Screen name="work-orders" options={stackHeader(tr('workOrders_title'))} />
          <Stack.Screen name="work-order/[id]" options={stackHeader(tr('workOrder_detail'))} />
          <Stack.Screen
            name="repair-approvals"
            options={stackHeader(approvalText(lang, 'approvals_title'))}
          />
          <Stack.Screen
            name="repair-approval/[id]"
            options={stackHeader(approvalText(lang, 'approval_detail'))}
          />
          <Stack.Screen
            name="messages"
            options={stackHeader(messageText(lang, 'messages_title'))}
          />
          <Stack.Screen
            name="message/new"
            options={stackHeader(messageText(lang, 'message_new_title'))}
          />
          <Stack.Screen
            name="message/[id]"
            options={stackHeader(messageText(lang, 'message_thread'))}
          />
          <Stack.Screen name="documents" options={stackHeader(tr('documents_title'))} />
          <Stack.Screen name="contact" options={stackHeader(tr('contact_title'))} />
        </Stack.Protected>
        <Stack.Protected guard={auth.stage !== 'authenticated'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
      {auth.stage === 'authenticated' && auth.locked ? <LockScreen /> : null}
      {update.kind === 'required' ? <UpdateRequired state={update} /> : null}
    </>
  );

  return (
    // On the web, direction is a CSS property inherited down the tree; native uses I18nManager.
    <View
      style={[
        { flex: 1 },
        web ? { direction: isRTL ? 'rtl' : 'ltr', backgroundColor: t.colors.bg } : null,
      ]}
    >
      {web ? (
        // A desktop browser would stretch fields, cards and the tab bar across the screen; the
        // web app keeps a phone-width column in the middle, overlays included. Native is as before.
        <View
          testID="web-column"
          style={{ flex: 1, width: '100%', maxWidth: WEB_MAX_WIDTH, alignSelf: 'center' }}
        >
          {app}
        </View>
      ) : (
        app
      )}
    </View>
  );
}
