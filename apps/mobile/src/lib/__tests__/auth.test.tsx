import { act, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { AppState, Platform, Text, type AppStateStatus } from 'react-native';
import { setAccessToken, request } from '@/lib/api';
import {
  AccountDisabledError,
  AuthProvider,
  CodeExpiredError,
  NotRegisteredError,
  useAuth,
  VerificationLostError,
  WrongCodeError,
  type AuthState,
} from '@/lib/auth';
import { getItem, setItem } from '@/lib/storage';
import { fetchMock, mockApi, offline, sent } from '@/test/api';
import { owner } from '@/test/fixtures';
import {
  confirmation,
  firebaseAuth,
  firebaseAuthModule,
  localAuth,
  notifications,
} from '@/test/native';
import { Providers, renderApp, seedSession, testQueryClient } from '@/test/render';
import { useClearCacheWhenSignedOut } from '@/lib/query-client';
import { useQuery } from '@tanstack/react-query';

let auth: AuthState | undefined;

function Probe() {
  auth = useAuth();
  return (
    <Text>
      {[
        auth.stage,
        auth.owner?.nameEn ?? 'nobody',
        auth.locked ? 'locked' : 'open',
        auth.biometricsEnabled ? 'bio-on' : 'bio-off',
        auth.biometricsAvailable ? 'bio-available' : 'no-bio',
        auth.justSignedIn ? 'new' : 'returning',
      ].join(' ')}
    </Text>
  );
}

function current(): AuthState {
  if (!auth) throw new Error('not rendered');
  return auth;
}

async function start() {
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
}

const exchange = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  owner,
};

beforeEach(() => {
  auth = undefined;
  setAccessToken(null);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('resuming a session', () => {
  it('is anonymous without a stored session', async () => {
    await start();
    expect(await screen.findByText('anonymous nobody open bio-off no-bio returning')).toBeTruthy();
  });

  it('resumes from the refresh token, restores the owner and registers for push', async () => {
    await seedSession();
    await start();
    expect(
      await screen.findByText('authenticated Salem Al Kaabi open bio-off no-bio returning'),
    ).toBeTruthy();
    await waitFor(() => {
      expect(sent('POST /api/owner/push-token')).toHaveLength(1);
    });
  });

  it('locks on open when the owner turned on Face ID / fingerprint', async () => {
    await seedSession();
    await setItem('biometrics', '1');
    localAuth.hasHardwareAsync.mockResolvedValue(true);
    await start();
    expect(
      await screen.findByText('authenticated Salem Al Kaabi locked bio-on bio-available returning'),
    ).toBeTruthy();
  });

  it('treats hardware without an enrolled face or finger as unavailable', async () => {
    localAuth.hasHardwareAsync.mockResolvedValue(true);
    localAuth.isEnrolledAsync.mockResolvedValue(false);
    await start();
    expect(await screen.findByText('anonymous nobody open bio-off no-bio returning')).toBeTruthy();
  });

  it('stays signed in offline with what was shown last, without registering for push', async () => {
    await seedSession();
    mockApi({ 'POST /api/auth/owner/refresh': offline() });
    await start();
    expect(await screen.findByText(/^authenticated Salem Al Kaabi/)).toBeTruthy();
    expect(notifications.getPermissionsAsync).not.toHaveBeenCalled();
  });

  it('signs in again offline when no owner was saved', async () => {
    await setItem('refreshToken', 'refresh-1');
    mockApi({ 'POST /api/auth/owner/refresh': offline() });
    await start();
    expect(await screen.findByText(/^anonymous/)).toBeTruthy();
  });

  it('ends the session when the refresh is refused', async () => {
    await seedSession();
    mockApi({ 'POST /api/auth/owner/refresh': { status: 401, body: {} } });
    await start();
    expect(await screen.findByText(/^anonymous/)).toBeTruthy();
    expect(await getItem('refreshToken')).toBeNull();
  });

  it('falls back to signing in when the saved owner is unreadable', async () => {
    await seedSession();
    await setItem('owner', '{not json');
    await start();
    expect(await screen.findByText(/^anonymous/)).toBeTruthy();
  });

  it('gives up on a native call that hangs and treats it as no session', async () => {
    jest.useFakeTimers();
    try {
      localAuth.hasHardwareAsync.mockReturnValue(new Promise<boolean>(() => undefined));
      await start();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(4000);
      });
      expect(screen.getByText(/^anonymous/)).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps a signed-in owner signed in when the refresh outlasts the splash', async () => {
    // A database waking up or a weak signal: the answer comes after the 4 s the splash waits.
    await seedSession();
    let answer: () => void = () => undefined;
    mockApi({
      'POST /api/auth/owner/refresh': () =>
        new Promise((r) => {
          answer = () => {
            r({ body: { accessToken: 'access-2', refreshToken: 'refresh-2', owner } });
          };
        }),
      'POST /api/owner/push-token': { body: { ok: true } },
    });
    jest.useFakeTimers();
    try {
      await start();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(4000);
      });
      expect(screen.getByText(/^authenticated Salem Al Kaabi/)).toBeTruthy();
      expect(sent('POST /api/owner/push-token')).toHaveLength(0);
      await act(async () => {
        answer();
        await jest.advanceTimersByTimeAsync(10);
      });
    } finally {
      answer(); // never leave the shared refresh pending for the next test
      jest.useRealTimers();
    }
    await waitFor(() => {
      expect(sent('POST /api/owner/push-token')).toHaveLength(1);
    });
    expect(await getItem('refreshToken')).toBe('refresh-2');
    expect(screen.getByText(/^authenticated/)).toBeTruthy();
  });

  it('signs out after a slow refresh once it comes back refused', async () => {
    await seedSession();
    let answer: () => void = () => undefined;
    mockApi({
      'POST /api/auth/owner/refresh': () =>
        new Promise((r) => {
          answer = () => {
            r({ status: 401, body: {} });
          };
        }),
    });
    jest.useFakeTimers();
    try {
      await start();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(4000);
      });
      expect(screen.getByText(/^authenticated/)).toBeTruthy();
      await act(async () => {
        answer();
        await jest.advanceTimersByTimeAsync(10);
      });
    } finally {
      answer(); // never leave the shared refresh pending for the next test
      jest.useRealTimers();
    }
    expect(await screen.findByText(/^anonymous nobody/)).toBeTruthy();
  });

  it('asks for the session while the biometric checks are still running, not after them', async () => {
    await seedSession();
    let finishCheck: (v: boolean) => void = () => undefined;
    localAuth.hasHardwareAsync.mockReturnValue(
      new Promise<boolean>((r) => {
        finishCheck = r;
      }),
    );
    await start();
    await waitFor(() => {
      expect(sent('POST /api/auth/owner/refresh')).toHaveLength(1);
    });
    expect(screen.getByText(/^loading/)).toBeTruthy();
    await act(async () => {
      finishCheck(false);
      await Promise.resolve();
    });
    expect(await screen.findByText(/^authenticated/)).toBeTruthy();
  });

  it('signs the owner out when a later request finds the session revoked', async () => {
    await seedSession();
    await start();
    await screen.findByText(/^authenticated/);
    mockApi({
      'GET /api/owner/me': { status: 401, body: {} },
      'POST /api/auth/owner/refresh': { status: 401, body: {} },
    });
    await act(async () => {
      await request('/api/owner/me').catch(() => undefined);
    });
    expect(screen.getByText('anonymous nobody open bio-off no-bio returning')).toBeTruthy();
  });
});

describe('signing in', () => {
  it('starts the next owner on an empty cache, even under a key the last owner left', async () => {
    const client = testQueryClient();
    // The previous owner's figures, left in the cache under the key the next owner's Home uses.
    client.setQueryData(['summary', 'leftover-test'], { owner: 'previous' });
    mockApi({
      'POST /api/auth/owner/exchange': { body: exchange },
      'POST /api/owner/push-token': { body: { ok: true } },
      'GET /api/owner/summary': { body: { owner: 'next' } },
    });
    function Figures() {
      const q = useQuery({
        queryKey: ['summary', 'leftover-test'],
        queryFn: () => request<{ owner: string }>('/api/owner/summary'),
        staleTime: Infinity,
      });
      return <Text>{`figures:${q.data?.owner ?? 'none'}`}</Text>;
    }
    function App() {
      const a = useAuth();
      auth = a;
      // As the root layout: its clean-up effect runs after the screens below have subscribed.
      useClearCacheWhenSignedOut(client, a.stage);
      return a.stage === 'authenticated' ? <Figures /> : <Text>{a.stage}</Text>;
    }
    await render(
      <Providers client={client}>
        <App />
      </Providers>,
    );
    await screen.findByText('anonymous');
    await act(() => current().sendCode('+971501234567'));
    await act(() => current().verifyCode('123456'));
    expect(await screen.findByText('figures:next')).toBeTruthy();
    expect(screen.queryByText('figures:previous')).toBeNull();
    client.clear();
  });

  it('asks Firebase to send again for a new code, and signs in with it', async () => {
    mockApi({
      'POST /api/auth/owner/exchange': { body: exchange },
      'POST /api/owner/push-token': { body: { ok: true } },
    });
    await start();
    await screen.findByText(/^anonymous/);
    await act(() => current().sendCode('+971501234567'));
    expect(firebaseAuth.signInWithPhoneNumber).toHaveBeenCalledTimes(1);
    expect(firebaseAuthModule.signInWithPhoneNumber).not.toHaveBeenCalled();
    await act(() => current().sendCode('+971501234567', { resend: true }));
    expect(firebaseAuthModule.signInWithPhoneNumber).toHaveBeenCalledWith('+971501234567', true);
    await act(() => current().verifyCode('123456'));
    expect(screen.getByText(/^authenticated Salem Al Kaabi/)).toBeTruthy();
  });

  it('sends the code, exchanges the Firebase token and stores the session', async () => {
    mockApi({
      'POST /api/auth/owner/exchange': { body: exchange },
      'POST /api/owner/push-token': { body: { ok: true } },
    });
    await start();
    await screen.findByText(/^anonymous/);
    await act(() => current().sendCode('+971501234567'));
    await act(() => current().verifyCode('123456'));
    expect(screen.getByText('authenticated Salem Al Kaabi open bio-off no-bio new')).toBeTruthy();
    expect(sent('POST /api/auth/owner/exchange')[0]?.body).toEqual({
      firebaseIdToken: 'id-token',
      device: { deviceId: 'IOS-VENDOR-0001', platform: 'ios', model: 'Pixel 8', pushToken: null },
    });
    expect(await getItem('refreshToken')).toBe('refresh-1');
    expect(JSON.parse((await getItem('owner')) ?? '')).toEqual(owner);
    await act(() => {
      current().clearJustSignedIn();
    });
    expect(screen.getByText(/returning$/)).toBeTruthy();
  });

  it.each([
    ['android', 'android'],
    ['web', 'web'],
  ] as const)('reports the %s platform to the API', async (os, platform) => {
    jest.replaceProperty(Platform, 'OS', os);
    mockApi({ 'POST /api/auth/owner/exchange': { body: exchange } });
    await start();
    await act(() => current().sendCode('+971501234567'));
    await act(() => current().verifyCode('123456'));
    expect(sent('POST /api/auth/owner/exchange')[0]?.body).toMatchObject({
      device: { platform },
    });
  });

  it('on a phone, checks no code while a request is out, as the phone SDK drops its verification', async () => {
    await start();
    await act(() => current().sendCode('+971501234567'));
    // A second request that does not answer: the one verification the SDK keeps is gone.
    firebaseAuthModule.signInWithPhoneNumber.mockReturnValueOnce(new Promise(() => undefined));
    void current().sendCode('+971501234567', { resend: true });
    await expect(current().verifyCode('123456')).rejects.toBeInstanceOf(VerificationLostError);
  });

  it('asks again for the same number as a resend, so Firebase answers it', async () => {
    await start();
    await act(() => current().sendCode('+971501234567'));
    expect(firebaseAuth.signInWithPhoneNumber).toHaveBeenCalledTimes(1);
    // The same number again (after giving up, or "Change number" and back) carries the resend.
    await act(() => current().sendCode('+971501234567'));
    expect(firebaseAuthModule.signInWithPhoneNumber).toHaveBeenLastCalledWith(
      '+971501234567',
      true,
    );
    // Another number is a first request.
    await act(() => current().sendCode('+971559876543'));
    expect(firebaseAuth.signInWithPhoneNumber).toHaveBeenLastCalledWith(
      expect.anything(),
      '+971559876543',
    );
  });

  it('in a browser, keeps the newest verification when an older request answers last', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const first = { confirm: jest.fn(() => Promise.reject(new Error('old verification'))) };
    const second = {
      confirm: jest.fn(() =>
        Promise.resolve({ user: { getIdToken: () => Promise.resolve('t2') } }),
      ),
    };
    let answerFirst: (c: typeof first) => void = () => undefined;
    firebaseAuth.signInWithPhoneNumber.mockReturnValueOnce(
      new Promise((resolve) => {
        answerFirst = resolve;
      }) as never,
    );
    // The same number asked again goes out as a resend.
    firebaseAuthModule.signInWithPhoneNumber.mockReturnValueOnce(Promise.resolve(second) as never);
    mockApi({ 'POST /api/auth/owner/exchange': { body: exchange } });
    await start();
    // The first request is given up on; the second answers; then the first, late.
    const late = current().sendCode('+971501234567');
    await act(() => current().sendCode('+971501234567'));
    answerFirst(first);
    await act(() => late);
    await act(() => current().verifyCode('123456'));
    expect(second.confirm).toHaveBeenCalledWith('123456');
    expect(first.confirm).not.toHaveBeenCalled();
  });

  it('refuses a code before one was sent', async () => {
    await start();
    await expect(current().verifyCode('123456')).rejects.toThrow('No pending verification');
    await expect(current().verifyCode('123456')).rejects.toBeInstanceOf(VerificationLostError);
  });

  it('tells an unknown number and a disabled account apart from other failures', async () => {
    await start();
    await act(() => current().sendCode('+971501234567'));
    mockApi({
      'POST /api/auth/owner/exchange': {
        status: 403,
        body: { error: { code: 'owner_not_registered', message: 'Unknown number' } },
      },
    });
    await expect(current().verifyCode('123456')).rejects.toBeInstanceOf(NotRegisteredError);
    mockApi({
      'POST /api/auth/owner/exchange': {
        status: 403,
        body: { error: { code: 'owner_disabled', message: 'Disabled' } },
      },
    });
    await expect(current().verifyCode('123456')).rejects.toBeInstanceOf(AccountDisabledError);
    mockApi({ 'POST /api/auth/owner/exchange': { status: 500, body: {} } });
    await expect(current().verifyCode('123456')).rejects.toMatchObject({ status: 500 });
    expect(current().stage).toBe('anonymous');
  });

  it('tells a code Firebase refused apart from a failed exchange', async () => {
    await start();
    await act(() => current().sendCode('+971501234567'));
    await expect(current().verifyCode('000000')).rejects.toBeInstanceOf(WrongCodeError);
    confirmation.confirm.mockRejectedValueOnce(
      Object.assign(new Error('expired'), { code: 'auth/session-expired' }),
    );
    await expect(current().verifyCode('123456')).rejects.toBeInstanceOf(CodeExpiredError);
    mockApi({ 'POST /api/auth/owner/exchange': offline() });
    const failed = current().verifyCode('123456');
    await expect(failed).rejects.toBeInstanceOf(TypeError);
    await expect(failed).rejects.not.toBeInstanceOf(WrongCodeError);
  });

  it('keeps the Firebase token after a correct code, so a retry does not reuse the spent code', async () => {
    await start();
    await act(() => current().sendCode('+971501234567'));
    mockApi({ 'POST /api/auth/owner/exchange': { status: 500, body: {} } });
    await expect(current().verifyCode('123456')).rejects.toMatchObject({ status: 500 });
    mockApi({ 'POST /api/auth/owner/exchange': { body: exchange } });
    await act(() => current().verifyCode('123456'));
    expect(current().stage).toBe('authenticated');
    // One confirmation, two exchanges with the same token.
    expect(confirmation.confirm).toHaveBeenCalledTimes(1);
    const exchanges = sent('POST /api/auth/owner/exchange');
    expect(exchanges).toHaveLength(2);
    expect(exchanges.map((r) => (r.body as { firebaseIdToken: string }).firebaseIdToken)).toEqual([
      'id-token',
      'id-token',
    ]);
  });
});

describe('signing out', () => {
  it('revokes the refresh token on the server and forgets the session', async () => {
    await seedSession();
    mockApi({ 'POST /api/auth/owner/logout': { body: { ok: true } } });
    await start();
    await screen.findByText(/^authenticated/);
    await act(() => current().signOut());
    expect(sent('POST /api/auth/owner/logout')[0]?.body).toEqual({ refreshToken: 'refresh-2' });
    expect(screen.getByText('anonymous nobody open bio-off no-bio returning')).toBeTruthy();
    expect(await getItem('refreshToken')).toBeNull();
    expect(await getItem('owner')).toBeNull();
  });

  it('first removes this phone push token, so a signed-out phone gets no more notifications', async () => {
    await seedSession();
    mockApi({
      'POST /api/auth/owner/logout': { body: { ok: true } },
      'DELETE /api/owner/push-token': { body: { ok: true } },
    });
    await start();
    await screen.findByText(/^authenticated/);
    fetchMock.mockClear();
    await act(() => current().signOut());
    const order = fetchMock.mock.calls.map(
      ([url, init]) => `${init?.method ?? 'GET'} ${new URL(url).pathname}`,
    );
    expect(order).toEqual(['DELETE /api/owner/push-token', 'POST /api/auth/owner/logout']);
    expect(sent('DELETE /api/owner/push-token')[0]?.headers.get('authorization')).toBe(
      'Bearer access-2',
    );
  });

  it('signs out locally even when the server cannot be reached', async () => {
    await seedSession();
    await start();
    await screen.findByText(/^authenticated/);
    mockApi({ 'POST /api/auth/owner/logout': offline() });
    await act(() => current().signOut());
    expect(screen.getByText(/^anonymous/)).toBeTruthy();
  });

  it('does not call the server without a refresh token', async () => {
    await start();
    await act(() => current().signOut());
    expect(sent('POST /api/auth/owner/logout')).toHaveLength(0);
  });
});

describe('biometric lock', () => {
  it('unlocks only after a successful face or fingerprint check', async () => {
    await seedSession();
    await setItem('biometrics', '1');
    await start();
    await screen.findByText(/ locked /);
    localAuth.authenticateAsync.mockResolvedValueOnce({ success: false });
    await act(async () => {
      expect(await current().unlock()).toBe(false);
    });
    expect(screen.getByText(/ locked /)).toBeTruthy();
    await act(async () => {
      expect(await current().unlock()).toBe(true);
    });
    expect(screen.getByText(/ open /)).toBeTruthy();
  });

  it('asks for the face or fingerprint in the owner language, with a real cancel label', async () => {
    await setItem('biometrics', '1');
    await renderApp(<Probe />, { lang: 'ar' });
    await screen.findByText(/ locked /);
    await act(async () => {
      await current().unlock();
    });
    expect(localAuth.authenticateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ promptMessage: 'افتح فامار', cancelLabel: 'إلغاء' }),
    );
    await act(() => current().setBiometrics(true));
    expect(localAuth.authenticateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ promptMessage: 'افتح فامار', cancelLabel: 'إلغاء' }),
    );
  });

  it('turns the lock on only after the owner proves it works, and off without a check', async () => {
    await start();
    await screen.findByText(/^anonymous/);
    localAuth.authenticateAsync.mockResolvedValueOnce({ success: false });
    await act(() => current().setBiometrics(true));
    expect(screen.getByText(/bio-off/)).toBeTruthy();
    expect(await getItem('biometrics')).toBeNull();
    await act(() => current().setBiometrics(true));
    expect(screen.getByText(/bio-on/)).toBeTruthy();
    expect(await getItem('biometrics')).toBe('1');
    localAuth.authenticateAsync.mockClear();
    await act(() => current().setBiometrics(false));
    expect(localAuth.authenticateAsync).not.toHaveBeenCalled();
    expect(screen.getByText(/bio-off/)).toBeTruthy();
  });

  it('locks again after more than 5 minutes in the background', async () => {
    const listeners: ((s: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    });
    const now = jest.spyOn(Date, 'now');
    await seedSession();
    await setItem('biometrics', '1');
    await start();
    await screen.findByText(/ locked /);
    await act(() => current().unlock());
    const emit = (s: AppStateStatus) => {
      for (const l of listeners) l(s);
    };

    now.mockReturnValue(1_000_000);
    await act(() => {
      emit('background');
    });
    now.mockReturnValue(1_000_000 + 60_000);
    await act(() => {
      emit('active');
    });
    expect(screen.getByText(/ open /)).toBeTruthy();

    await act(() => {
      emit('inactive');
    });
    now.mockReturnValue(1_060_000 + 5 * 60_000 + 1);
    await act(() => {
      emit('active');
    });
    expect(screen.getByText(/ locked /)).toBeTruthy();
  });

  it('never locks when the lock is off', async () => {
    const listeners: ((s: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    });
    const now = jest.spyOn(Date, 'now');
    await seedSession();
    await start();
    await screen.findByText(/^authenticated/);
    now.mockReturnValue(0);
    await act(() => {
      for (const l of listeners) l('background');
    });
    now.mockReturnValue(60 * 60_000);
    await act(() => {
      for (const l of listeners) l('active');
    });
    expect(screen.getByText(/ open /)).toBeTruthy();
  });
});

it('refuses to be used outside the provider', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(renderHook(() => useAuth())).rejects.toThrow('useAuth outside AuthProvider');
});
