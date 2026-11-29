import * as Device from 'expo-device';
import * as LocalAuthentication from 'expo-local-authentication';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';
import {
  ApiRequestError,
  request,
  setAccessToken,
  setSessionLostHandler,
  refreshSession,
  type RefreshOutcome,
} from './api';
import { QueryClientContext } from '@tanstack/react-query';
import { confirmCode, startPhoneSignIn, type Confirmation } from './firebase';
import { dropOwnerData } from './query-client';
import { useI18nIfAny } from './i18n';
import { messages } from './messages';
import { forgetPushToken, registerForPush } from './push';
import { endServerSession } from './sign-out';
import { deviceId, getItem, setItem } from './storage';
import type { OwnerProfile } from './types';

export type AuthStage = 'loading' | 'anonymous' | 'authenticated';

export interface AuthState {
  stage: AuthStage;
  owner: Pick<OwnerProfile, 'id' | 'nameAr' | 'nameEn' | 'preferredLang'> | null;
  /** Face ID / fingerprint gate. */
  locked: boolean;
  biometricsEnabled: boolean;
  biometricsAvailable: boolean;
  /** Set once after the first successful sign-in so we can offer the biometric opt-in. */
  justSignedIn: boolean;
  /** `resend`: a new code for the number already asked, from the code screen. */
  sendCode: (phoneE164: string, options?: { resend?: boolean }) => Promise<void>;
  verifyCode: (code: string) => Promise<void>;
  signOut: () => Promise<void>;
  unlock: () => Promise<boolean>;
  setBiometrics: (on: boolean) => Promise<void>;
  clearJustSignedIn: () => void;
}

const Ctx = createContext<AuthState | null>(null);
const LOCK_AFTER_MS = 5 * 60 * 1000;
/** What the start-up refresh reads as when it outlasts the splash's 4 s (see the bootstrap). */
const SLOW_REFRESH: RefreshOutcome = { ok: false, reason: 'transient' };

export class NotRegisteredError extends Error {}
export class AccountDisabledError extends Error {}
/** Firebase refused the code itself; any other failure (the API, the network) is not the code. */
export class WrongCodeError extends Error {}

/** The code (or its verification) has run out: only a new code helps, not another try. */
export class CodeExpiredError extends Error {}
/**
 * The phone lost the verification the code belongs to (Android: "Cannot create
 * PhoneAuthCredential without either sessionInfo + smsCode", after a second code was asked for):
 * the code cannot be checked any more, only a new one helps.
 */
export class VerificationLostError extends Error {}

/** The sign-in error texts that mean the verification itself is gone. */
const VERIFICATION_LOST = /PhoneAuthCredential|sessionInfo|verification-id/i;

const WRONG_CODE = ['auth/invalid-verification-code', 'auth/missing-verification-code'];
// auth/code-expired from the web SDK, auth/session-expired from the Android one.
const EXPIRED_CODE = ['auth/code-expired', 'auth/session-expired'];

function firebaseCodeIn(e: unknown, codes: string[]): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  const message = e instanceof Error ? e.message : '';
  return codes.some((c) => code === c || message.includes(c));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<AuthStage>('loading');
  const [owner, setOwner] = useState<AuthState['owner']>(null);
  const [locked, setLocked] = useState(false);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [justSignedIn, setJustSignedIn] = useState(false);
  const confirmation = useRef<Confirmation | null>(null);
  // A confirmation can be used once: after a correct code the Firebase token is kept, so a retry
  // after a failed exchange (server or network) does not ask Firebase again and fail.
  const idToken = useRef<string | null>(null);
  const backgroundedAt = useRef<number | null>(null);
  // The app's query cache (none in tests that render the provider alone).
  const queryClient = useContext(QueryClientContext);
  // The face or fingerprint prompt in the owner's language; the callbacks read the latest.
  const i18n = useI18nIfAny();
  const bioPrompt = useRef({ promptMessage: '', cancelLabel: '' });
  bioPrompt.current = {
    promptMessage: i18n ? i18n.t('bio_prompt') : messages.en.bio_prompt,
    cancelLabel: i18n ? i18n.t('cancel') : messages.en.cancel,
  };

  // Resume the session from the stored refresh token.
  useEffect(() => {
    const endSession = () => {
      setAccessToken(null);
      setStage('anonymous');
      setOwner(null);
    };
    // Never let a native call keep the splash screen up: anything slower than 4 s or failing is
    // treated as "no session" and the user simply signs in again.
    const withTimeout = <T,>(p: Promise<T>, fallback: T) =>
      Promise.race([
        p,
        new Promise<T>((r) =>
          setTimeout(() => {
            r(fallback);
          }, 4000),
        ),
      ]).catch(() => fallback);
    void (async () => {
      try {
        // The refresh is the slow part (the network) and the splash waits for it: start it at
        // once, alongside the keychain and biometric checks, instead of after them.
        const refreshing = refreshSession();
        // A refresh slower than the splash allows (a database waking up, a weak signal) is not a
        // refusal: it counts as no connection, so an owner who was signed in stays signed in, and
        // its answer is applied when it comes. Screens' requests wait for the same refresh.
        const refreshed = withTimeout(refreshing, SLOW_REFRESH);
        const [bio, savedOwner, hasHw] = await Promise.all([
          withTimeout(getItem('biometrics'), null),
          withTimeout(getItem('owner'), null),
          withTimeout(LocalAuthentication.hasHardwareAsync(), false),
        ]);
        const enrolled = hasHw
          ? await withTimeout(LocalAuthentication.isEnrolledAsync(), false)
          : false;
        setBiometricsAvailable(hasHw && enrolled);
        setBiometricsEnabled(bio === '1');
        const r = await refreshed;
        // A refused refresh ends the session; no connection keeps the owner signed in with what
        // was shown last (the offline banner explains), and the next request refreshes again.
        const keep = r.ok || (r.reason === 'transient' && !!savedOwner);
        if (keep) {
          if (savedOwner) setOwner(JSON.parse(savedOwner) as AuthState['owner']);
          setStage('authenticated');
          setLocked(bio === '1');
          if (r.ok) void registerForPush();
          else if (r === SLOW_REFRESH)
            void refreshing.then((late) => {
              if (late.ok) void registerForPush();
              else if (late.reason !== 'transient') endSession();
            });
        } else setStage('anonymous');
      } catch (e) {
        if (__DEV__) console.warn('[auth] bootstrap failed', e);
        setStage('anonymous');
      }
    })();
    setSessionLostHandler(endSession);
  }, []);

  // Lock after 5 minutes in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') backgroundedAt.current = Date.now();
      else if (
        state === 'active' &&
        biometricsEnabled &&
        backgroundedAt.current &&
        Date.now() - backgroundedAt.current > LOCK_AFTER_MS
      ) {
        setLocked(true);
      }
    });
    return () => {
      sub.remove();
    };
  }, [biometricsEnabled]);

  const sendSeq = useRef(0);
  const lastPhone = useRef<string | null>(null);
  const sendCode = useCallback(async (phoneE164: string, options?: { resend?: boolean }) => {
    // The same number again (after a request given up on, or "Change number" and back) is a
    // resend: without its token Firebase treats it as the first request and never answers.
    // The native SDK makes a plain request when it has no token yet.
    const resend = options?.resend === true || phoneE164 === lastPhone.current;
    lastPhone.current = phoneE164;
    const seq = ++sendSeq.current;
    const native = Platform.OS !== 'web';
    if (native) {
      // The phone SDK keeps one verification for the whole app: every request drops the one the
      // last code belongs to, and the last answer to arrive sets it (NativeRNFBTurboAuth:
      // mVerificationId = null at each request, written by onCodeSent; confirm checks only it).
      // So while a request is out, no code can be checked, and the answer that arrives is the one.
      confirmation.current = null;
      idToken.current = null;
    }
    const next = await startPhoneSignIn(phoneE164, resend);
    // In a browser each verification is its own: the newest request wins, and an older one that
    // answers late cannot put its verification back.
    if (!native && seq !== sendSeq.current) return;
    confirmation.current = next;
    idToken.current = null;
  }, []);

  const verifyCode = useCallback(
    async (code: string) => {
      // No code was sent in this session (the page was reloaded, or the app came back later):
      // only a new code helps, as when the phone lost its verification.
      if (!confirmation.current) throw new VerificationLostError('No pending verification');
      if (!idToken.current) {
        try {
          idToken.current = await confirmCode(confirmation.current, code);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (firebaseCodeIn(e, WRONG_CODE)) throw new WrongCodeError(message);
          if (firebaseCodeIn(e, EXPIRED_CODE)) throw new CodeExpiredError(message);
          const raw = (e as { code?: unknown } | null)?.code;
          const code = typeof raw === 'string' ? raw : '';
          if (VERIFICATION_LOST.test(message) || VERIFICATION_LOST.test(code))
            throw new VerificationLostError(message);
          throw e;
        }
      }
      try {
        const res = await request<{
          accessToken: string;
          refreshToken: string;
          owner: NonNullable<AuthState['owner']>;
        }>('/api/auth/owner/exchange', {
          method: 'POST',
          body: JSON.stringify({
            firebaseIdToken: idToken.current,
            device: {
              deviceId: await deviceId(),
              platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android',
              model: Device.modelName ?? '',
              pushToken: null,
            },
          }),
        });
        idToken.current = null;
        setAccessToken(res.accessToken);
        await setItem('refreshToken', res.refreshToken);
        await setItem('owner', JSON.stringify(res.owner));
        // Before the owner's screens mount: a query left from a previous owner must not be the
        // first thing they subscribe to (the layout's clean-up runs only after they have).
        if (queryClient) dropOwnerData(queryClient);
        setOwner(res.owner);
        setJustSignedIn(true);
        setStage('authenticated');
        void registerForPush();
      } catch (e) {
        if (e instanceof ApiRequestError && e.code === 'owner_not_registered')
          throw new NotRegisteredError(e.message);
        if (e instanceof ApiRequestError && e.code === 'owner_disabled')
          throw new AccountDisabledError(e.message);
        throw e;
      }
    },
    [queryClient],
  );

  const signOut = useCallback(async () => {
    await endServerSession({
      readRefreshToken: () => getItem('refreshToken'),
      forgetPushToken,
      logout: (refreshToken) =>
        request('/api/auth/owner/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        }),
    });
    setAccessToken(null);
    await setItem('refreshToken', null);
    await setItem('owner', null);
    setOwner(null);
    setStage('anonymous');
    setLocked(false);
  }, []);

  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({
      ...bioPrompt.current,
      fallbackLabel: '',
      disableDeviceFallback: false,
    });
    if (r.success) setLocked(false);
    return r.success;
  }, []);

  const setBiometrics = useCallback(async (on: boolean) => {
    if (on) {
      const r = await LocalAuthentication.authenticateAsync({ ...bioPrompt.current });
      if (!r.success) return;
    }
    await setItem('biometrics', on ? '1' : null);
    setBiometricsEnabled(on);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      stage,
      owner,
      locked,
      biometricsEnabled,
      biometricsAvailable,
      justSignedIn,
      sendCode,
      verifyCode,
      signOut,
      unlock,
      setBiometrics,
      clearJustSignedIn: () => {
        setJustSignedIn(false);
      },
    }),
    [
      stage,
      owner,
      locked,
      biometricsEnabled,
      biometricsAvailable,
      justSignedIn,
      sendCode,
      verifyCode,
      signOut,
      unlock,
      setBiometrics,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
