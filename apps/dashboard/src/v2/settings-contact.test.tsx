// @vitest-environment jsdom
/** Vamar's contact details shown in the owner app, on the settings page. */
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall } from '@/test/api';
import { settings } from './test-fixtures';
import { renderV2 } from './test-render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SAVED = settings({
  contactPhone: '+97143334444',
  contactWhatsapp: '+971501112222',
  contactEmail: 'owners@vamar.ae',
  contactAddress: 'Office 1203, Bay Square, Business Bay, Dubai',
});

describe('SettingsPage, Vamar contact details', () => {
  it('shows the saved lines, checks them like the API and sends only the changed ones', async () => {
    const { api, user } = await renderV2('/settings', {
      routes: {
        'GET /api/staff/settings': SAVED,
        'PATCH /api/staff/settings': (c: ApiCall) => ({ ...SAVED, ...(c.body as object) }),
      },
    });
    expect(await screen.findByText('Vamar contact details shown in the owner app')).toBeTruthy();
    const phone = screen.getByRole('textbox', { name: /^Phone/ });
    const whatsapp = screen.getByRole('textbox', { name: /^WhatsApp number/ });
    const email = screen.getByRole('textbox', { name: /^Email/ });
    const address = screen.getByRole('textbox', { name: /^Address/ });
    expect(phone).toHaveProperty('value', '+97143334444');
    expect(whatsapp.getAttribute('dir')).toBe('ltr');
    expect(email).toHaveProperty('value', 'owners@vamar.ae');
    expect(address).toHaveProperty('value', 'Office 1203, Bay Square, Business Bay, Dubai');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', true);

    await user.clear(whatsapp);
    await user.type(whatsapp, '0501');
    await user.clear(email);
    await user.type(email, 'owners@');
    expect(
      screen.getByText('Enter a UAE mobile number in international format, such as +971501234567.'),
    ).toBeTruthy();
    expect(screen.getByText('Enter a valid email address, such as name@example.com.')).toBeTruthy();
    expect(save).toHaveProperty('disabled', true);

    // Spaces in a number are fine; an empty line clears it.
    await user.clear(whatsapp);
    await user.type(whatsapp, '+971 50 999 8888');
    await user.clear(email);
    await user.clear(address);
    await user.click(save);
    expect(await screen.findByText('Settings saved.')).toBeTruthy();
    expect(api.last('PATCH', '/api/staff/settings').body).toEqual({
      weekStart: 'monday',
      hijriDisplay: false,
      showBeforeFeeLabel: true,
      ownersSeeInvoiceFiles: true,
      largeExpenseAlertFils: 500_000,
      repairApprovalThresholdFils: 500_000,
      repairApprovalSilenceDays: 3,
      contactWhatsapp: '+971509998888',
      contactEmail: '',
      contactAddress: '',
    });
  });

  it('is read-only for data entry, in Arabic', async () => {
    await renderV2('/settings', {
      role: 'editor',
      lang: 'ar',
      routes: { 'GET /api/staff/settings': SAVED },
    });
    expect(await screen.findByText('بيانات تواصل فامار في تطبيق الملاك')).toBeTruthy();
    const whatsapp = screen.getByRole('textbox', { name: /^رقم واتساب/ });
    expect(whatsapp).toHaveProperty('disabled', true);
    expect(whatsapp).toHaveProperty('value', '+971501112222');
    expect(screen.queryByRole('button', { name: 'حفظ' })).toBeNull();
  });
});
