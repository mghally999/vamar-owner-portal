import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Linking, StyleSheet, Text } from 'react-native';
import { todayInDubai } from '@vamar/shared';
import SettingsScreen from '../../../app/settings';
import { API_BASE } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getItem, setItem } from '@/lib/storage';
import { mockApi, sent } from '@/test/api';
import { cheque, deviceItem, summary } from '@/test/fixtures';
import {
  application,
  constants,
  localAuth,
  notifications,
  print,
  sharing,
  updates,
} from '@/test/native';
import { renderApp } from '@/test/render';
import { router } from '@/test/router';
import { ltr } from '@/lib/bidi';

const today = todayInDubai();

/** GET /api/owner/me with the owner's own record as Vamar keeps it. */
function profile(over: Record<string, unknown> = {}) {
  return {
    id: 'owner-1',
    nameAr: 'سالم الكعبي',
    nameEn: 'Salem Al Kaabi',
    phoneE164: '+971501234567',
    email: 'salem@example.com',
    preferredLang: 'en',
    status: 'active',
    emiratesId: '784-1980-1234567-1',
    passportNo: 'N1234567',
    nationality: 'Emirati',
    altPhone: '',
    address: 'Villa 12, Street 4, Al Barsha 2, Dubai',
    bankName: 'Emirates NBD',
    bankAccountName: 'Salem Mohammed Al Kaabi',
    iban: 'AE070331234567890123456',
    bankAccountNo: '1012345678901',
    ...over,
  };
}
const year = today.slice(0, 4);

function Stage() {
  return <Text>{`stage:${useAuth().stage}`}</Text>;
}

async function open(lang: 'ar' | 'en' = 'en') {
  const result = await renderApp(
    <>
      <Stage />
      <SettingsScreen />
    </>,
    { lang },
  );
  await screen.findByText('stage:authenticated');
  return result;
}

beforeEach(() => {
  mockApi({
    'GET /api/auth/owner/devices': {
      body: {
        items: [
          deviceItem(),
          deviceItem({ id: 'dev-2', model: '', platform: 'ios', current: false }),
          deviceItem({ id: 'dev-3', model: 'Old phone', revokedAt: '2026-10-01T00:00:00Z' }),
        ],
      },
    },
    'GET /api/owner/me': { body: profile() },
    'PATCH /api/owner/me': { body: { ok: true } },
    'POST /api/auth/owner/logout': { body: { ok: true } },
    'DELETE /api/owner/push-token': { body: { ok: true } },
  });
});

describe('Settings', () => {
  it('shows the owner, the signed-in devices and the app version', async () => {
    await open();
    expect(await screen.findByText('Salem Al Kaabi')).toBeTruthy();
    expect(await screen.findByText('Pixel 8')).toBeTruthy();
    // Like devices are told apart by when they were signed in.
    expect(screen.getAllByText('Signed in on 1 Sep 2026').length).toBeGreaterThan(0);
    expect(screen.getByText('This device')).toBeTruthy();
    // A device without a model name is shown by its platform; revoked devices are hidden.
    expect(screen.getByText('iPhone')).toBeTruthy();
    expect(screen.queryByText('Old phone')).toBeNull();
    expect(screen.getAllByText('20 Oct 2026')).toHaveLength(2);
    expect(screen.getByText('Vamar Owner Portal · Version 1.4.0')).toBeTruthy();
  });

  it('shows the version of the app config in the web app, which has no native build', async () => {
    application.nativeApplicationVersion = null;
    constants.expoConfig = { version: '1.2.0', extra: { eas: { projectId: 'eas-project-1' } } };
    await open();
    expect(await screen.findByText('Vamar Owner Portal · Version 1.2.0')).toBeTruthy();
  });

  it('shows the Arabic name in Arabic and a fallback version', async () => {
    application.nativeApplicationVersion = null;
    await open('ar');
    expect(await screen.findByText('سالم الكعبي')).toBeTruthy();
    expect(screen.getByText(/0\.1\.0/)).toBeTruthy();
    // The platform of a device without a model name is in Arabic too.
    expect(await screen.findByText('آيفون')).toBeTruthy();
  });

  it('switches the language, tells the API and reloads the app', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'English' }));
    expect(sent('PATCH /api/owner/me')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'العربية' }));
    await waitFor(() => {
      expect(sent('PATCH /api/owner/me')[0]?.body).toEqual({ preferredLang: 'ar' });
    });
    expect(await getItem('lang')).toBe('ar');
    expect(updates.reloadAsync).toHaveBeenCalled();
  });

  it('reloads only once the server has the new language, or after 3 seconds', async () => {
    let answer: (reply: { body: unknown }) => void = () => undefined;
    mockApi({
      'PATCH /api/owner/me': () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'العربية' }));
    await waitFor(() => {
      expect(sent('PATCH /api/owner/me')).toHaveLength(1);
    });
    expect(updates.reloadAsync).not.toHaveBeenCalled();
    answer({ body: { ok: true } });
    await waitFor(() => {
      expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    });
  });

  it('does not wait more than 3 seconds for a server that does not answer', async () => {
    mockApi({ 'PATCH /api/owner/me': () => new Promise(() => undefined) });
    await open();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    try {
      await fireEvent.press(screen.getByRole('button', { name: 'العربية' }));
      await act(() => {
        jest.advanceTimersByTime(2_900);
      });
      expect(updates.reloadAsync).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(200);
        await Promise.resolve();
      });
      await waitFor(() => {
        expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('switches the theme and remembers it', async () => {
    await open();
    const white = screen.getByRole('button', { name: 'White' });
    expect(white.props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(white);
    expect(screen.getByRole('button', { name: 'White' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole('button', { name: 'Default' }).props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(await getItem('theme')).toBe('white');
  });

  it('explains why notifications are not reaching the phone, and turns them off', async () => {
    notifications.getPermissionsAsync.mockResolvedValue({ status: 'denied' });
    notifications.requestPermissionsAsync.mockResolvedValue({ status: 'denied' });
    await setItem('pushState', 'denied');
    await open();
    const [notificationsSwitch] = screen.getAllByRole('switch');
    expect(notificationsSwitch?.props.value).toBe(true);
    expect(
      await screen.findByText(
        'Allow notifications for Vamar in the phone settings to receive alerts.',
      ),
    ).toBeTruthy();

    await fireEvent(notificationsSwitch!, 'valueChange', false);
    await waitFor(() => {
      expect(sent('DELETE /api/owner/push-token')).toHaveLength(1);
    });
    expect(await getItem('notifications')).toBe('0');
    expect(screen.queryByText(/Allow notifications/)).toBeNull();
  });

  it('turns notifications back on and registers the phone', async () => {
    await setItem('notifications', '0');
    await open();
    const [notificationsSwitch] = screen.getAllByRole('switch');
    await waitFor(() => {
      expect(notificationsSwitch?.props.value).toBe(false);
    });
    await fireEvent(notificationsSwitch!, 'valueChange', true);
    await waitFor(() => {
      expect(sent('POST /api/owner/push-token').length).toBeGreaterThan(0);
    });
    expect(await getItem('notifications')).toBe('1');
    await waitFor(async () => {
      expect(await getItem('pushState')).toBe('registered');
    });
    expect(screen.queryByText('Switched off.')).toBeNull();
  });

  it('offers the biometric lock only where the phone supports it', async () => {
    await open();
    const lock = screen.getAllByRole('switch')[1];
    expect(lock?.props.disabled).toBe(true);
  });

  it('turns the biometric lock on after a successful check', async () => {
    localAuth.hasHardwareAsync.mockResolvedValue(true);
    await open();
    const lock = screen.getAllByRole('switch')[1]!;
    await waitFor(() => {
      expect(lock.props.disabled).toBe(false);
    });
    await fireEvent(lock, 'valueChange', true);
    await waitFor(async () => {
      expect(await getItem('biometrics')).toBe('1');
    });
    expect(localAuth.authenticateAsync).toHaveBeenCalled();
  });

  it("shares this month's statement as a PDF", async () => {
    mockApi({
      'GET /api/owner/cheques': {
        body: { items: [cheque(), cheque({ id: 'b', status: 'cleared' })], nextCursor: null },
      },
    });
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'This month (PDF)' }));
    await waitFor(() => {
      expect(sharing.shareAsync).toHaveBeenCalled();
    });
    const [req] = sent('GET /api/owner/cheques');
    expect(req?.query.get('month')).toBe(today.slice(0, 7));
    expect(req?.query.get('limit')).toBe('100');
    const html = print.printToFileAsync.mock.calls[0]?.[0].html ?? '';
    expect(html).toContain('Salem Al Kaabi');
    expect(html).toContain('Cheques: 2');
    // Ready for another statement once the share sheet is open.
    expect(screen.getByRole('button', { name: 'This month (PDF)' })).toBeTruthy();
  });

  it('lists every cheque of the month in its statement, page after page', async () => {
    mockApi({
      'GET /api/owner/cheques': (req) =>
        req.query.get('cursor') === 'p2'
          ? { body: { items: [cheque({ id: 'c', tenantName: 'Second Page' })], nextCursor: null } }
          : { body: { items: [cheque(), cheque({ id: 'b' })], nextCursor: 'p2' } },
    });
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'This month (PDF)' }));
    await waitFor(() => {
      expect(sharing.shareAsync).toHaveBeenCalled();
    });
    expect(sent('GET /api/owner/cheques')).toHaveLength(2);
    const html = print.printToFileAsync.mock.calls[0]?.[0].html ?? '';
    expect(html).toContain('Cheques: 3');
    expect(html).toContain('Second Page');
  });

  it('makes the yearly statement for a year the owner picks', async () => {
    const y = Number(year);
    mockApi({
      'GET /api/owner/statement-years': { body: { years: [y, y - 1] } },
      'GET /api/owner/summary': { body: summary({ preset: 'custom' }) },
      'GET /api/owner/cheques': { body: { items: [cheque()], nextCursor: null } },
      'GET /api/owner/expenses': { body: { items: [], nextCursor: null } },
      'GET /api/owner/disputes': { body: { items: [], nextCursor: null } },
    });
    await open();
    expect(screen.getByText('Yearly statement (PDF)')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: String(y - 1) }));
    await fireEvent.press(screen.getByRole('button', { name: `Statement for ${String(y - 1)}` }));
    await waitFor(() => {
      expect(sharing.shareAsync).toHaveBeenCalled();
    });
    expect(Object.fromEntries(sent('GET /api/owner/summary')[0]!.query)).toEqual({
      from: `${String(y - 1)}-01-01`,
      to: `${String(y - 1)}-12-31`,
    });
    const html = print.printToFileAsync.mock.calls[0]?.[0].html ?? '';
    expect(html).toContain(`Salem Al Kaabi · ${String(y - 1)}`);
    expect(html.match(/<tr class="month"/g)).toHaveLength(12);
  });

  it('signs out the other devices', async () => {
    mockApi({ 'POST /api/auth/owner/devices/revoke-others': { body: { ok: true } } });
    await open();
    await screen.findByText('Pixel 8');
    // Asked first; Cancel does nothing.
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out other devices' }));
    expect(
      screen.getByText(
        'Every other phone and browser signed in to your account will be signed out.',
      ),
    ).toBeTruthy();
    expect(sent('POST /api/auth/owner/devices/revoke-others')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(sent('POST /api/auth/owner/devices/revoke-others')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out other devices' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sign them out' }));
    await waitFor(() => {
      expect(sent('POST /api/auth/owner/devices/revoke-others')).toHaveLength(1);
    });
    await waitFor(() => {
      expect(sent('GET /api/auth/owner/devices')).toHaveLength(2);
    });
  });

  it('opens the privacy policy at its English text in English, and as it is in Arabic', async () => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const first = await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Privacy policy' }));
    expect(Linking.openURL).toHaveBeenCalledWith(`${API_BASE}/privacy#en`);
    await first.unmount();
    await open('ar');
    await fireEvent.press(screen.getByRole('button', { name: 'سياسة الخصوصية' }));
    expect(Linking.openURL).toHaveBeenLastCalledWith(`${API_BASE}/privacy`);
  });

  it('lists every approval request, answered ones too', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Approval requests' }));
    expect(router.push).toHaveBeenCalledWith('/repair-approvals');
  });

  it('signs out', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('stage:anonymous')).toBeTruthy();
    expect(sent('POST /api/auth/owner/logout')).toHaveLength(1);
  });

  it('asks for confirmation before requesting deletion, and can be cancelled', async () => {
    await open();
    expect(
      screen.getByText(
        'Your account will be disabled immediately and Vamar will delete your data within 30 days.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Request account deletion' }));
    expect(screen.getByRole('button', { name: 'Request deletion' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Request deletion' })).toBeNull();
    expect(sent('POST /api/owner/account/delete-request')).toHaveLength(0);
  });

  it('requests deletion and then signs out', async () => {
    mockApi({ 'POST /api/owner/account/delete-request': { body: { ok: true } } });
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Request account deletion' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Request deletion' }));
    expect(await screen.findByText('stage:anonymous')).toBeTruthy();
    expect(sent('POST /api/owner/account/delete-request')[0]?.body).toEqual({ reason: '' });
  });
});

describe('Settings, accessibility and failures', () => {
  it('names both switches for screen readers', async () => {
    await open();
    expect(screen.getByRole('switch', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Face ID / fingerprint lock' })).toBeTruthy();
  });

  it('says so when the month statement cannot be made', async () => {
    mockApi({ 'GET /api/owner/cheques': { status: 500, body: {} } });
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'This month (PDF)' }));
    expect(
      await screen.findByText('Something went wrong. Pull to refresh or try again.'),
    ).toBeTruthy();
    expect(sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('stays signed in and says so when the deletion request fails', async () => {
    mockApi({ 'POST /api/owner/account/delete-request': { status: 500, body: {} } });
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Request account deletion' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Request deletion' }));
    expect(
      await screen.findByText('Something went wrong. Pull to refresh or try again.'),
    ).toBeTruthy();
    expect(screen.getByText('stage:authenticated')).toBeTruthy();
  });
});

describe('Settings, my profile', () => {
  it('shows the owner details Vamar keeps, read only, with the IBAN in groups of four', async () => {
    await open();
    const details = within(await screen.findByTestId('owner-details'));
    expect(await details.findByText('+971501234567')).toBeTruthy();
    expect(details.getByText('My profile')).toBeTruthy();
    expect(details.getByText('salem@example.com')).toBeTruthy();
    expect(details.getByText('784-1980-1234567-1')).toBeTruthy();
    expect(details.getByText('N1234567')).toBeTruthy();
    expect(details.getByText('Emirati')).toBeTruthy();
    expect(details.getByText('Villa 12, Street 4, Al Barsha 2, Dubai')).toBeTruthy();
    expect(details.getByText('Emirates NBD')).toBeTruthy();
    expect(details.getByText('Account holder')).toBeTruthy();
    expect(details.getByText('Salem Mohammed Al Kaabi')).toBeTruthy();
    expect(details.getByText('AE07 0331 2345 6789 0123 456')).toBeTruthy();
    expect(details.getByText('1012345678901')).toBeTruthy();
    // Nothing to type in: the owner reads them, and Vamar changes them.
    expect(screen.container.queryAll((n) => n.type === 'TextInput')).toHaveLength(0);
    expect(details.getByText('To change any of these details, contact Vamar.')).toBeTruthy();
    await fireEvent.press(details.getByTestId('profile-changes'));
    expect(router.push).toHaveBeenLastCalledWith('/contact');
  });

  it('leaves out the details Vamar has not filled in, and those of an older API', async () => {
    mockApi({
      'GET /api/owner/me': {
        body: profile({
          email: null,
          emiratesId: '',
          passportNo: '   ',
          nationality: null,
          iban: '',
          bankAccountNo: undefined,
          address: undefined,
          bankName: undefined,
          bankAccountName: undefined,
        }),
      },
    });
    await open();
    const details = within(await screen.findByTestId('owner-details'));
    expect(await details.findByText('+971501234567')).toBeTruthy();
    for (const label of [
      'Email',
      'Emirates ID',
      'Passport no.',
      'Nationality',
      'Address',
      'Bank',
      'Account holder',
      'IBAN',
      'Account no.',
      'Other number',
    ])
      expect(details.queryByText(label)).toBeNull();
    expect(details.getByText('Mobile')).toBeTruthy();
  });

  it('lays the numbers left to right in Arabic with nothing extra to copy', async () => {
    await open('ar');
    const details = within(await screen.findByTestId('owner-details'));
    const iban = await details.findByText('AE07 0331 2345 6789 0123 456');
    expect(StyleSheet.flatten(iban.props.style)).toMatchObject({ writingDirection: 'ltr' });
    expect(iban.props.selectable).toBe(true);
    expect(details.getByText('رقم الآيبان')).toBeTruthy();
    expect(details.queryByText(ltr('AE07 0331 2345 6789 0123 456'))).toBeNull();
    expect(details.getByText('لتعديل أي من هذه البيانات، تواصل مع فامار.')).toBeTruthy();
  });

  it('says when the details could not be loaded, and loads them again', async () => {
    mockApi({ 'GET /api/owner/me': { status: 500, body: {} } });
    await open();
    expect(await screen.findByText('Your details could not be loaded.')).toBeTruthy();
    mockApi({ 'GET /api/owner/me': { body: profile() } });
    await fireEvent.press(
      within(screen.getByTestId('owner-details')).getByRole('button', { name: 'Retry' }),
    );
    expect(await screen.findByText('AE07 0331 2345 6789 0123 456')).toBeTruthy();
  });

  it('opens My documents and Contact Vamar', async () => {
    await open();
    await fireEvent.press(screen.getByText('My documents'));
    expect(router.push).toHaveBeenLastCalledWith('/documents');
    await fireEvent.press(screen.getAllByText('Contact Vamar')[0]!);
    expect(router.push).toHaveBeenLastCalledWith('/contact');
  });
});
