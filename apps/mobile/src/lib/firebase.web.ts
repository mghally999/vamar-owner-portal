/// <reference lib="dom" />
/**
 * Firebase phone sign-in for the owner web app (/app). Same contract as firebase.ts (native), but
 * through the Firebase JS SDK with an invisible reCAPTCHA, which Firebase requires on the web.
 * The page's host must be in Firebase > Authentication > Settings > Authorised domains.
 */
import { getApps, initializeApp } from 'firebase/app';
import {
  browserSessionPersistence,
  connectAuthEmulator,
  initializeAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type ConfirmationResult,
} from 'firebase/auth';

const app =
  getApps()[0] ??
  initializeApp({
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
  });
const auth = initializeAuth(app, { persistence: browserSessionPersistence });

const emulatorHost = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;
if (emulatorHost) {
  connectAuthEmulator(auth, `http://${emulatorHost}`, { disableWarnings: true });
}

export type Confirmation = ConfirmationResult;

/**
 * An invisible reCAPTCHA of its own for one request. A challenge serves once: reused after a
 * successful send, the next request in the same page only fetched the reCAPTCHA settings and
 * never asked for a code. Each request now has its own and removes it when it ends, so a request
 * given up on that ends late cannot clear the challenge a newer request is using.
 */
function invisibleVerifier(): { verifier: RecaptchaVerifier; dispose: () => void } {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const verifier = new RecaptchaVerifier(auth, el, { size: 'invisible' });
  return {
    verifier,
    dispose: () => {
      verifier.clear();
      el.remove();
    },
  };
}

/** `_resend` matters only to the native SDK; a browser request always sends a new code. */
export async function startPhoneSignIn(phoneE164: string, _resend = false): Promise<Confirmation> {
  const challenge = invisibleVerifier();
  try {
    return await signInWithPhoneNumber(auth, phoneE164, challenge.verifier);
  } finally {
    // The confirmation does not need the challenge: done with it, sent or not.
    challenge.dispose();
  }
}

/** Confirm the SMS code and return a fresh Firebase ID token; the Firebase session is discarded. */
export async function confirmCode(confirmation: Confirmation, code: string): Promise<string> {
  const cred = await confirmation.confirm(code);
  const token = await cred.user.getIdToken(true);
  await signOut(auth);
  return token;
}
