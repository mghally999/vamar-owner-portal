import { describe, expect, it } from 'vitest';
import {
  isRequestReason,
  reasonLabel,
  REQUEST_REASONS,
  requestBody,
  requestSubject,
  whatsappDigits,
  whatsappText,
  whatsappUrl,
} from './contact-request';

describe('a request to Vamar', () => {
  it('names the reason and the unit in the subject, in the owner language', () => {
    expect(
      requestSubject({ reason: 'vacant', unitLabel: 'Oasis Tower 1204', note: '', lang: 'en' }),
    ).toBe('Unit vacant for a long time · Oasis Tower 1204');
    expect(requestSubject({ reason: 'maintenance', unitLabel: null, note: 'x', lang: 'ar' })).toBe(
      'الصيانة',
    );
  });

  it('puts the note first, then the reason and the unit on their own lines', () => {
    expect(
      requestBody({
        reason: 'payment',
        unitLabel: 'برج الواحة 1204',
        note: '  The cheque of May bounced.\r\nPlease call me. ',
        lang: 'en',
      }),
    ).toBe(
      'The cheque of May bounced.\nPlease call me.\n\nReason: Payment or cheque\nUnit: برج الواحة 1204',
    );
    // No note: the details alone, and no unit line without a unit.
    expect(requestBody({ reason: 'other', unitLabel: null, note: '   ', lang: 'ar' })).toBe(
      'السبب: أمر آخر',
    );
  });

  it('carries no invisible direction marks into what is stored or sent', () => {
    const text = whatsappText(
      { reason: 'vacant', unitLabel: 'برج الواحة 1204', note: 'Unit 1204', lang: 'ar' },
      'سالم الكعبي',
    );
    expect(text).not.toMatch(/[‎‏⁦-⁩]/);
    expect(text.split('\n')[0]).toBe(
      'مرحباً فامار، معكم سالم الكعبي. أرسلت طلباً في تطبيق الملاك.',
    );
  });

  it('knows its five reasons, each worded in both languages', () => {
    expect(REQUEST_REASONS).toEqual(['vacant', 'maintenance', 'contract', 'payment', 'other']);
    for (const r of REQUEST_REASONS) {
      expect(reasonLabel(r, 'ar')).not.toBe(reasonLabel(r, 'en'));
      expect(isRequestReason(r)).toBe(true);
    }
    expect(isRequestReason('sell')).toBe(false);
    expect(isRequestReason(undefined)).toBe(false);
  });
});

describe('WhatsApp', () => {
  it('takes only the digits of the number', () => {
    expect(whatsappDigits('+971 50-123 4567')).toBe('971501234567');
    expect(whatsappDigits('')).toBe('');
    expect(whatsappDigits(null)).toBe('');
  });

  it('opens a chat with the Arabic text encoded, or none without a number', () => {
    expect(whatsappUrl('+971501234567', 'مرحباً فامار\nUnit 1204 & more')).toBe(
      `https://wa.me/971501234567?text=${encodeURIComponent('مرحباً فامار\nUnit 1204 & more')}`,
    );
    expect(whatsappUrl('+971501234567', 'مرحباً')).toBe(
      'https://wa.me/971501234567?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7%D9%8B',
    );
    expect(whatsappUrl('+971501234567')).toBe('https://wa.me/971501234567');
    expect(whatsappUrl('', 'hello')).toBeNull();
    expect(whatsappUrl(undefined)).toBeNull();
  });
});
