import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Keyboard, Linking, Platform, StyleSheet, Text } from 'react-native';
import PhoneScreen from '../../../app/(auth)/index';
import NotRegisteredScreen from '../../../app/(auth)/not-registered';
import OtpScreen from '../../../app/(auth)/otp';
import { useAuth } from '@/lib/auth';
import { mockApi, offline, sent } from '@/test/api';
import { owner } from '@/test/fixtures';
import { confirmation, firebaseAuth, firebaseAuthModule, firebaseUser } from '@/test/native';
import { renderApp } from '@/test/render';
import { routeState, router } from '@/test/router';

function Stage() {
  return <Text>{`stage:${useAuth().stage}`}</Text>;
}

describe('Phone number', () => {
  async function open() {
    await renderApp(<PhoneScreen />, { signedIn: false });
    return screen.findByLabelText('Mobile number');
  }

  it('keeps the button off until the number is a UAE mobile', async () => {
    const input = await open();
    const send = screen.getByRole('button', { name: 'Send code' });
    expect(send.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(input, '4123');
    expect(
      screen.getByRole('button', { name: 'Send code' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
    await fireEvent.changeText(input, '50 123 4567');
    expect(
      screen.getByRole('button', { name: 'Send code' }).props.accessibilityState,
    ).toMatchObject({ disabled: false });
  });

  it.each([
    ['50 123 4567', '+971501234567'],
    ['0501234567', '+971501234567'],
    ['971 55 123 4567', '+971551234567'],
    ['+971 52 765 4321', '+971527654321'],
  ])('sends the code for %s to %s and opens the code screen', async (typed, e164) => {
    const input = await open();
    await fireEvent.changeText(input, typed);
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith({
        pathname: '/(auth)/otp',
        params: { phone: e164 },
      });
    });
    expect(firebaseAuth.signInWithPhoneNumber).toHaveBeenCalledWith(expect.anything(), e164);
  });

  it('explains the expected format when the keyboard submits a wrong number', async () => {
    const input = await open();
    await fireEvent.changeText(input, '+44 7700 900123');
    await fireEvent(input, 'submitEditing');
    expect(
      screen.getByText('Enter the 9 digits after +971, starting with 5 (for example 50 123 4567).'),
    ).toBeTruthy();
    expect(firebaseAuth.signInWithPhoneNumber).not.toHaveBeenCalled();
    // Editing the number takes the message (and the red border) away.
    await fireEvent.changeText(input, '501234567');
    expect(
      screen.queryByText(
        'Enter the 9 digits after +971, starting with 5 (for example 50 123 4567).',
      ),
    ).toBeNull();
    expect(
      StyleSheet.flatten(screen.getByLabelText('Mobile number').props.style),
    ).not.toMatchObject({ borderColor: '#a33a2f' });
  });

  it('says when the code could not be sent', async () => {
    firebaseAuth.signInWithPhoneNumber.mockRejectedValue(new Error('auth/too-many-requests'));
    const input = await open();
    await fireEvent.changeText(input, '501234567');
    await fireEvent(input, 'submitEditing');
    expect(
      await screen.findByText(
        'We could not send the code to this number. Check the number and try again.',
      ),
    ).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('gives up after 20 seconds without an answer, and a late answer opens nothing', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    try {
      let answer: (c: typeof confirmation) => void = () => undefined;
      firebaseAuth.signInWithPhoneNumber.mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const input = await open();
      await fireEvent.changeText(input, '501234567');
      await fireEvent(input, 'submitEditing');
      await act(() => {
        jest.advanceTimersByTime(20_000);
      });
      expect(
        await screen.findByText(
          'We could not send the code to this number. Check the number and try again.',
        ),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: 'Send code' }).props.accessibilityState,
      ).toMatchObject({ disabled: false });
      await act(async () => {
        answer(confirmation);
        await Promise.resolve();
      });
      expect(router.push).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('is in Arabic for Arabic', async () => {
    await renderApp(<PhoneScreen />, { lang: 'ar', signedIn: false });
    expect(await screen.findByText('تسجيل الدخول')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'إرسال الرمز' })).toBeTruthy();
  });
});

describe('Verification code', () => {
  beforeEach(() => {
    routeState.params = { phone: '+971501234567' };
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  /** Opens the screen and sends a code, as the phone screen did before navigating here. */
  async function open() {
    await renderApp(
      <>
        <Stage />
        <OtpScreen />
      </>,
      { signedIn: false },
    );
    await screen.findByText('stage:anonymous');
    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => {
      // On this screen every request is a resend for the number already asked.
      expect(firebaseAuthModule.signInWithPhoneNumber).toHaveBeenCalledWith('+971501234567', true);
    });
    return screen.getByLabelText('Enter the code');
  }

  it('names the number the code went to', async () => {
    await open();
    // The number sits in a left-to-right isolate so its "+" stays in front in Arabic too.
    expect(screen.getByText('We sent a 6-digit code to \u2066+971501234567\u2069.')).toBeTruthy();
  });

  it('accepts digits only, up to six, and verifies as soon as six are in', async () => {
    mockApi({
      'POST /api/auth/owner/exchange': {
        body: { accessToken: 'a', refreshToken: 'r', owner },
      },
      'POST /api/owner/push-token': { body: { ok: true } },
    });
    const input = await open();
    await fireEvent.changeText(input, '12-34');
    expect(screen.getByLabelText('Enter the code').props.value).toBe('1234');
    expect(screen.getByRole('button', { name: 'Verify' }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await fireEvent.changeText(input, '1234567');
    expect(await screen.findByText('stage:authenticated')).toBeTruthy();
    // The number pad does not stay open over Home.
    await waitFor(() => {
      expect(dismiss).toHaveBeenCalled();
    });
    expect(confirmation.confirm).toHaveBeenCalledWith('123456');
    expect(sent('POST /api/auth/owner/exchange')).toHaveLength(1);
  });

  it('says a wrong code is wrong and clears it', async () => {
    const input = await open();
    await fireEvent.changeText(input, '000000');
    expect(await screen.findByText('The code is not correct. Try again.')).toBeTruthy();
    expect(screen.getByLabelText('Enter the code').props.value).toBe('');
    expect(screen.getByText('stage:anonymous')).toBeTruthy();
  });

  it('keeps a right code after the server or the connection fails, and signs in on retry', async () => {
    mockApi({ 'POST /api/auth/owner/exchange': { status: 500, body: {} } });
    const input = await open();
    await fireEvent.changeText(input, '123456');
    expect(
      await screen.findByText('Something went wrong. Check your connection and try again.'),
    ).toBeTruthy();
    expect(screen.queryByText('The code is not correct. Try again.')).toBeNull();
    expect(screen.getByLabelText('Enter the code').props.value).toBe('123456');
    mockApi({ 'POST /api/auth/owner/exchange': offline() });
    await fireEvent.press(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => {
      expect(sent('POST /api/auth/owner/exchange')).toHaveLength(2);
    });
    expect(
      screen.getByText('Something went wrong. Check your connection and try again.'),
    ).toBeTruthy();
    mockApi({
      'POST /api/auth/owner/exchange': { body: { accessToken: 'a', refreshToken: 'r', owner } },
      'POST /api/owner/push-token': { body: { ok: true } },
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('stage:authenticated')).toBeTruthy();
    // The code was confirmed with Firebase once; the retries reuse its token.
    expect(confirmation.confirm).toHaveBeenCalledTimes(1);
  });

  it.each(['auth/code-expired', 'auth/session-expired'])(
    'says an expired code (%s) needs a new one and clears it',
    async (code) => {
      confirmation.confirm.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
      const input = await open();
      await fireEvent.changeText(input, '123456');
      expect(await screen.findByText('This code has expired. Send a new code.')).toBeTruthy();
      expect(screen.getByLabelText('Enter the code').props.value).toBe('');
      expect(
        screen.queryByText('Something went wrong. Check your connection and try again.'),
      ).toBeNull();
    },
  );

  it('does not verify a short code', async () => {
    const input = await open();
    await fireEvent.changeText(input, '12345');
    await fireEvent.press(screen.getByRole('button', { name: 'Verify' }));
    expect(confirmation.confirm).not.toHaveBeenCalled();
  });

  it('sends an unknown number to the not-registered screen', async () => {
    mockApi({
      'POST /api/auth/owner/exchange': {
        status: 403,
        body: { error: { code: 'owner_not_registered', message: 'Unknown' } },
      },
    });
    const input = await open();
    await fireEvent.changeText(input, '123456');
    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith('/(auth)/not-registered');
    });
  });

  it('tries the entered code again with the button', async () => {
    mockApi({
      'POST /api/auth/owner/exchange': {
        status: 403,
        body: { error: { code: 'owner_not_registered', message: 'Unknown' } },
      },
    });
    const input = await open();
    await fireEvent.changeText(input, '123456');
    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledTimes(1);
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => {
      expect(sent('POST /api/auth/owner/exchange')).toHaveLength(2);
    });
  });

  it('sends a disabled account to the not-registered screen in its disabled form', async () => {
    mockApi({
      'POST /api/auth/owner/exchange': {
        status: 403,
        body: { error: { code: 'owner_disabled', message: 'Disabled' } },
      },
    });
    const input = await open();
    await fireEvent.changeText(input, '123456');
    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith({
        pathname: '/(auth)/not-registered',
        params: { disabled: '1' },
      });
    });
  });

  it('goes back to change the number', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Change number' }));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  describe('sending a new code', () => {
    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    });
    afterEach(() => {
      jest.useRealTimers();
    });
    const resend = () => screen.getByRole('button', { name: 'Send a new code' });

    it('says a new code was sent, and rests the button for 30 seconds', async () => {
      await open();
      expect(await screen.findByText('We sent a new code.')).toBeTruthy();
      expect(resend().props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(resend());
      expect(firebaseAuthModule.signInWithPhoneNumber).toHaveBeenCalledTimes(1);
      await act(() => {
        jest.advanceTimersByTime(30_000);
      });
      expect(resend().props.accessibilityState).toMatchObject({ disabled: false });
      await fireEvent.press(resend());
      await waitFor(() => {
        expect(firebaseAuthModule.signInWithPhoneNumber).toHaveBeenCalledTimes(2);
      });
    });

    it('says when a new code could not be sent', async () => {
      await open();
      await act(() => {
        jest.advanceTimersByTime(30_000);
      });
      firebaseAuthModule.signInWithPhoneNumber.mockRejectedValueOnce(
        new Error('auth/too-many-requests'),
      );
      await fireEvent.press(resend());
      // On a phone the refused request has already dropped the earlier verification.
      expect(
        await screen.findByText(
          'A new code could not be sent, and the earlier one no longer works. Send a new code again.',
        ),
      ).toBeTruthy();
      expect(screen.queryByText('We sent a new code.')).toBeNull();
    });

    /**
     * The phone SDK as it is (NativeRNFBTurboAuth.java): one verification for the whole app,
     * dropped by every request and set by the last answer to arrive; a code is checked against
     * it, whatever confirmation object the app holds. Requests after the first never answer here.
     */
    function singleNativeVerification() {
      let current: number | null = null;
      let next = 0;
      const request = () => {
        current = null;
        next += 1;
        if (next > 1) return new Promise<never>(() => undefined);
        current = next;
        return Promise.resolve({
          confirm: (code: string) =>
            current === null
              ? Promise.reject(
                  new Error(
                    'Cannot create PhoneAuthCredential without either sessionInfo + smsCode',
                  ),
                )
              : code === '123456'
                ? Promise.resolve({ user: firebaseUser })
                : Promise.reject(new Error('auth/invalid-verification-code')),
        });
      };
      firebaseAuthModule.signInWithPhoneNumber.mockImplementation(request as never);
      firebaseAuth.signInWithPhoneNumber.mockImplementation(request as never);
    }

    it('on a phone, says the earlier code is gone once a new one could not be sent', async () => {
      singleNativeVerification();
      await open();
      await act(() => {
        jest.advanceTimersByTime(30_000);
      });
      await fireEvent.press(resend());
      await act(() => {
        jest.advanceTimersByTime(20_000);
      });
      expect(
        await screen.findByText(
          'A new code could not be sent, and the earlier one no longer works. Send a new code again.',
        ),
      ).toBeTruthy();
      expect(resend().props.accessibilityState).toMatchObject({ disabled: false });
      // The earlier code cannot be checked any more: the screen asks for a new one.
      await fireEvent.changeText(screen.getByLabelText('Enter the code'), '123456');
      expect(
        await screen.findByText('This code can no longer be checked. Send a new code.'),
      ).toBeTruthy();
      expect(screen.getByText('stage:anonymous')).toBeTruthy();
    });

    it('in a browser, keeps the code already sent usable when a new one could not be sent', async () => {
      jest.replaceProperty(Platform, 'OS', 'web');
      mockApi({
        'POST /api/auth/owner/exchange': { body: { accessToken: 'a', refreshToken: 'r', owner } },
        'POST /api/owner/push-token': { body: { ok: true } },
      });
      await open();
      await act(() => {
        jest.advanceTimersByTime(30_000);
      });
      // Firebase never answers the second request; in a browser the first stays its own.
      firebaseAuthModule.signInWithPhoneNumber.mockReturnValueOnce(new Promise(() => undefined));
      await fireEvent.press(resend());
      await act(() => {
        jest.advanceTimersByTime(20_000);
      });
      expect(
        await screen.findByText(
          'We could not send the code to this number. Check the number and try again.',
        ),
      ).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('Enter the code'), '123456');
      expect(await screen.findByText('stage:authenticated')).toBeTruthy();
    });
  });

  it('asks for a new code when none was sent in this session (a reload of the code screen)', async () => {
    // Opened straight on the code screen: no "Send a new code" press, so no verification.
    await renderApp(
      <>
        <Stage />
        <OtpScreen />
      </>,
      { signedIn: false },
    );
    await screen.findByText('stage:anonymous');
    await fireEvent.changeText(screen.getByLabelText('Enter the code'), '123456');
    expect(
      await screen.findByText('This code can no longer be checked. Send a new code.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Enter the code').props.value).toBe('');
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
  });

  it('asks for a new code when the phone lost the verification the code belongs to', async () => {
    confirmation.confirm.mockRejectedValueOnce(
      new Error(
        'Cannot create PhoneAuthCredential without either sessionInfo + smsCode from confirmationResultConfirm',
      ),
    );
    const input = await open();
    await fireEvent.changeText(input, '123456');
    expect(
      await screen.findByText('This code can no longer be checked. Send a new code.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Enter the code').props.value).toBe('');
    expect(screen.queryByText(/Pull to refresh/)).toBeNull();
  });

  it('does not resend without a number', async () => {
    routeState.params = {};
    await renderApp(<OtpScreen />, { signedIn: false });
    await fireEvent.press(await screen.findByRole('button', { name: 'Send a new code' }));
    expect(firebaseAuthModule.signInWithPhoneNumber).not.toHaveBeenCalled();
    expect(firebaseAuth.signInWithPhoneNumber).not.toHaveBeenCalled();
  });

  it('sends the owner back to the number when opened without one (a reload of the web app)', async () => {
    routeState.params = {};
    await renderApp(<OtpScreen />, { signedIn: false });
    await screen.findByRole('button', { name: 'Send a new code' });
    expect(screen.queryByText(/undefined/)).toBeNull();
    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith('/(auth)');
    });
  });
});

describe('Not registered', () => {
  it('explains the app is invite only and offers to call Vamar or try another number', async () => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await renderApp(<NotRegisteredScreen />, { signedIn: false });
    expect(await screen.findByText('This number is not registered')).toBeTruthy();
    expect(screen.getByText(/property owners managed by Vamar/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Call Vamar' }));
    expect(Linking.openURL).toHaveBeenCalledWith('tel:+971505589967');
    await fireEvent.press(screen.getByRole('button', { name: 'Try another number' }));
    expect(router.replace).toHaveBeenCalledWith('/(auth)');
  });

  it('says when the account is disabled', async () => {
    routeState.params = { disabled: '1' };
    await renderApp(<NotRegisteredScreen />, { signedIn: false });
    expect(await screen.findByText('Account disabled')).toBeTruthy();
    expect(
      screen.getByText('Your account is currently disabled. Please contact Vamar.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try another number' })).toBeTruthy();
  });
});
