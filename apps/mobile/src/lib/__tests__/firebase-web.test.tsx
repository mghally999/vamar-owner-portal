/**
 * The web app's Firebase phone sign-in (firebase.web.ts): every request has a reCAPTCHA of its
 * own. Reused after a success, the next request in the same page never asked for a code.
 */
import type * as WebFirebase from '../firebase.web';

interface FakeVerifier {
  clear: jest.Mock;
  element: { remove: jest.Mock };
}

const mockVerifiers: FakeVerifier[] = [];
const mockSignIn = jest.fn();

jest.mock('firebase/app', () => ({
  getApps: () => [],
  initializeApp: () => ({ name: 'web' }),
}));
jest.mock('firebase/auth', () => ({
  browserSessionPersistence: {},
  connectAuthEmulator: jest.fn(),
  initializeAuth: () => ({ name: 'auth' }),
  signOut: () => Promise.resolve(),
  signInWithPhoneNumber: (...args: unknown[]) => mockSignIn(...args) as unknown,
  RecaptchaVerifier: function MockRecaptchaVerifier(_auth: unknown, mockElement: unknown) {
    const verifier = { clear: jest.fn(), element: mockElement };
    mockVerifiers.push(verifier as FakeVerifier);
    return verifier;
  },
}));

const g = globalThis as Record<string, unknown>;

beforeEach(() => {
  mockVerifiers.length = 0;
  mockSignIn.mockReset();
  g.document = {
    createElement: () => ({ remove: jest.fn() }),
    body: { appendChild: jest.fn() },
  };
});

afterEach(() => {
  delete g.document;
});

function load(): typeof WebFirebase {
  let mod: typeof WebFirebase | undefined;
  jest.isolateModules(() => {
    mod = jest.requireActual<typeof WebFirebase>('../firebase.web');
  });
  if (!mod) throw new Error('not loaded');
  return mod;
}

describe('the web phone sign-in', () => {
  it('gives every request a reCAPTCHA of its own and removes it when the request ends', async () => {
    const web = load();
    mockSignIn.mockResolvedValue({ confirm: jest.fn() });
    await web.startPhoneSignIn('+971501234567');
    await web.startPhoneSignIn('+971501234567');
    expect(mockVerifiers).toHaveLength(2);
    expect(mockSignIn.mock.calls[0]?.[2]).toBe(mockVerifiers[0]);
    expect(mockSignIn.mock.calls[1]?.[2]).toBe(mockVerifiers[1]);
    for (const v of mockVerifiers) {
      expect(v.clear).toHaveBeenCalledTimes(1);
      expect(v.element.remove).toHaveBeenCalledTimes(1);
    }
  });

  it('a request given up on that fails late clears only its own reCAPTCHA', async () => {
    const web = load();
    let failFirst: (e: Error) => void = () => undefined;
    mockSignIn
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          failFirst = reject;
        }),
      )
      .mockReturnValueOnce(new Promise(() => undefined));
    const abandoned = web.startPhoneSignIn('+971501234567');
    void web.startPhoneSignIn('+971501234567');
    failFirst(new Error('auth/network-request-failed'));
    await expect(abandoned).rejects.toThrow('auth/network-request-failed');
    expect(mockVerifiers[0]?.clear).toHaveBeenCalledTimes(1);
    // The newer request's challenge is untouched while it is still out.
    expect(mockVerifiers[1]?.clear).not.toHaveBeenCalled();
  });
});
