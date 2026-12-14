import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';
import ContactScreen from '../../../app/contact';
import { setAccessToken } from '@/lib/api';
import { ltr } from '@/lib/bidi';
import { mockApi, sent } from '@/test/api';
import { unit } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import { routeState, router } from '@/test/router';

const contact = {
  contactPhone: '+97143334444',
  contactWhatsapp: '+971501234567',
  contactEmail: 'owners@vamar.ae',
  contactAddress: 'Office 1204, Bay Square, Business Bay, Dubai',
};

function me(settings: Partial<typeof contact> = contact) {
  return {
    body: {
      id: 'owner-1',
      nameAr: 'سالم الكعبي',
      nameEn: 'Salem Al Kaabi',
      phoneE164: '+971500000001',
      email: null,
      preferredLang: 'en',
      status: 'active',
      settings: {
        weekStart: 'mon',
        hijriDisplay: false,
        showBeforeFeeLabel: true,
        ownersSeeInvoiceFiles: true,
        contactPhone: '',
        contactWhatsapp: '',
        contactEmail: '',
        contactAddress: '',
        ...settings,
      },
    },
  };
}

const units = {
  body: {
    items: [
      unit(),
      unit({ id: 'unit-2', unitNo: '305', occupied: false, tenantName: null, contractId: null }),
    ],
  },
};

let openURL: jest.SpyInstance;

beforeEach(() => {
  setAccessToken('access-1');
  openURL = jest.spyOn(Linking, 'openURL').mockClear().mockResolvedValue(true);
  mockApi({
    'GET /api/owner/me': me(),
    'GET /api/owner/units': units,
    'POST /api/owner/messages': { body: { id: 'th-9', messages: [] } },
  });
});

async function open(lang: 'ar' | 'en' = 'en') {
  await renderApp(<ContactScreen />, { signedIn: false, lang });
}

describe('Contact Vamar', () => {
  it('shows the phone, WhatsApp, email and office, each opening its app', async () => {
    await open();
    expect(await screen.findByText('+97143334444')).toBeTruthy();
    expect(screen.getByText('+971501234567')).toBeTruthy();
    expect(screen.getByText('owners@vamar.ae')).toBeTruthy();
    expect(screen.getByText('Office 1204, Bay Square, Business Bay, Dubai')).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Call +97143334444' }));
    expect(openURL).toHaveBeenLastCalledWith('tel:+97143334444');
    await fireEvent.press(screen.getByRole('link', { name: 'Chat on WhatsApp' }));
    expect(openURL).toHaveBeenLastCalledWith('https://wa.me/971501234567');
    await fireEvent.press(screen.getByRole('link', { name: 'Write to owners@vamar.ae' }));
    expect(openURL).toHaveBeenLastCalledWith('mailto:owners@vamar.ae');
    // The address is to read (and copy), not a link.
    expect(within(screen.getByTestId('contact-address')).queryByRole('link')).toBeNull();
  });

  it('hides the lines Vamar left empty', async () => {
    mockApi({
      'GET /api/owner/me': me({
        contactPhone: '',
        contactWhatsapp: '+971501234567',
        contactEmail: '  ',
        contactAddress: '',
      }),
    });
    await open();
    expect(await screen.findByText('+971501234567')).toBeTruthy();
    expect(screen.queryByTestId('contact-phone')).toBeNull();
    expect(screen.queryByTestId('contact-email')).toBeNull();
    expect(screen.queryByTestId('contact-address')).toBeNull();
    expect(screen.queryByText('Phone')).toBeNull();
  });

  it('says so when Vamar has added no contact details, and still takes a request', async () => {
    mockApi({ 'GET /api/owner/me': me({}) });
    await open();
    expect(
      await screen.findByText(
        'Vamar has not added its contact details yet. You can still send a request below.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeTruthy();
  });

  it('keeps the numbers whole in Arabic', async () => {
    await open('ar');
    expect(await screen.findByText(ltr('+97143334444'))).toBeTruthy();
    expect(screen.getByText(ltr('owners@vamar.ae'))).toBeTruthy();
    expect(screen.getByText('الهاتف')).toBeTruthy();
    expect(screen.getByText('واتساب')).toBeTruthy();
  });
});

describe('Send a request', () => {
  it('asks for a reason first', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Choose a reason.')).toBeTruthy();
    // One box to type in: the note.
    expect(screen.container.queryAll((n) => n.type === 'TextInput')).toHaveLength(1);
    expect(sent('POST /api/owner/messages')).toHaveLength(0);
  });

  it('creates a thread about the unit, then opens WhatsApp with the request in Arabic', async () => {
    let whatsappOpenedBeforeThread: boolean | null = null;
    mockApi({
      'POST /api/owner/messages': () => {
        whatsappOpenedBeforeThread = openURL.mock.calls.length > 0;
        return { body: { id: 'th-9', messages: [] } };
      },
    });
    await open('ar');
    await fireEvent.press(await screen.findByRole('button', { name: 'الصيانة' }));
    await fireEvent.press(await screen.findByRole('button', { name: `برج الواحة ${ltr('1204')}` }));
    await fireEvent.changeText(
      screen.getByLabelText('ملاحظة (اختياري)'),
      'المكيف لا يعمل منذ أسبوع.',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'إرسال الطلب' }));
    expect(await screen.findByText('أُرسل طلبك إلى فامار.')).toBeTruthy();

    const [req] = sent('POST /api/owner/messages');
    expect(req?.body).toEqual({
      subject: 'الصيانة · برج الواحة 1204',
      body: 'المكيف لا يعمل منذ أسبوع.\n\nالسبب: الصيانة\nالوحدة: برج الواحة 1204',
      linkType: 'unit',
      linkId: 'unit-1',
    });
    const text =
      'مرحباً فامار، معكم سالم الكعبي. أرسلت طلباً في تطبيق الملاك.\n' +
      'المكيف لا يعمل منذ أسبوع.\n\nالسبب: الصيانة\nالوحدة: برج الواحة 1204';
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(
      `https://wa.me/971501234567?text=${encodeURIComponent(text)}`,
    );
    // The thread first, WhatsApp after it.
    expect(whatsappOpenedBeforeThread).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'عرض المحادثة' }));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/message/[id]',
      params: { id: 'th-9' },
    });
  });

  it('sends a request about no unit in particular, with the note left out when empty', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Contract or renewal' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Your request was sent to Vamar.')).toBeTruthy();
    expect(sent('POST /api/owner/messages')[0]?.body).toEqual({
      subject: 'Contract or renewal',
      body: 'Reason: Contract or renewal',
    });
    expect(openURL).toHaveBeenCalledWith(
      `https://wa.me/971501234567?text=${encodeURIComponent(
        'Hello Vamar, this is Salem Al Kaabi. I have sent a request in the owner app.\nReason: Contract or renewal',
      )}`,
    );
  });

  it('still reports the request sent when WhatsApp cannot open, and offers it again', async () => {
    openURL.mockRejectedValueOnce(new Error('No app to open the link'));
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Payment or cheque' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(
      await screen.findByText(
        'Your request was sent to Vamar in the app. WhatsApp could not be opened.',
      ),
    ).toBeTruthy();
    expect(sent('POST /api/owner/messages')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Send it on WhatsApp too' }));
    expect(openURL).toHaveBeenCalledTimes(2);
    expect(openURL.mock.calls[1]?.[0]).toMatch(/^https:\/\/wa\.me\/971501234567\?text=/);
  });

  it('only creates the thread when Vamar has no WhatsApp number', async () => {
    mockApi({ 'GET /api/owner/me': me({ contactPhone: '+97143334444' }) });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Other' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Your request was sent to Vamar.')).toBeTruthy();
    expect(openURL).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Send it on WhatsApp too' })).toBeNull();
  });

  it('offers WhatsApp by a tap of its own in the web app', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Maintenance' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Your request was sent to Vamar.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send it on WhatsApp too' })).toBeTruthy();
  });

  it('says when the request could not be sent, and opens no WhatsApp', async () => {
    mockApi({ 'POST /api/owner/messages': { status: 429, body: {} } });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Maintenance' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(
      await screen.findByText(
        "You've sent a lot of messages in the last hour. Please try again a little later.",
      ),
    ).toBeTruthy();
    expect(openURL).not.toHaveBeenCalled();
    expect(screen.queryByTestId('request-sent')).toBeNull();
  });

  it('starts with the reason and the unit chosen from a vacant unit, and can start over', async () => {
    routeState.params = { reason: 'vacant', unitId: 'unit-2' };
    await open();
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Oasis Tower 305' }).props.accessibilityState,
      ).toMatchObject({ selected: true });
    });
    expect(
      screen.getByRole('button', { name: 'Unit vacant for a long time' }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Your request was sent to Vamar.')).toBeTruthy();
    expect(sent('POST /api/owner/messages')[0]?.body).toMatchObject({
      subject: 'Unit vacant for a long time · Oasis Tower 305',
      linkType: 'unit',
      linkId: 'unit-2',
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Send another request' }));
    expect(
      screen.getByRole('button', { name: 'No particular unit' }).props.accessibilityState,
    ).toMatchObject({ selected: true });
  });
});
