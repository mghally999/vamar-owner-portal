import { describe, expect, it } from 'vitest';
import { isolateIfForeign, ltr, ltrIn, percentText, signedIn, textDirection } from './bidi';

describe('ltr', () => {
  it('wraps the run in a left-to-right isolate and keeps it intact', () => {
    expect(ltr('+971500000001')).toBe('\u2066+971500000001\u2069');
    expect(ltr('+971500000001').slice(1, -1)).toBe('+971500000001');
  });
});

describe('the direction of staff text', () => {
  it('follows its first letter, and has none without letters', () => {
    expect(textDirection('تم تحديد جلسة بتاريخ 4 ديسمبر 2026.')).toBe('rtl');
    expect(textDirection('2026: تم فتح القضية')).toBe('rtl');
    expect(textDirection('Hearing set for 4 December.')).toBe('ltr');
    expect(textDirection('GL-2026-0417')).toBe('ltr');
    expect(textDirection('2,500.00')).toBeNull();
  });

  it('isolates a value only where it reads the other way from the app', () => {
    expect(isolateIfForeign('رصيد غير كافٍ', false)).toBe('\u2068رصيد غير كافٍ\u2069');
    expect(isolateIfForeign('رصيد غير كافٍ', true)).toBe('رصيد غير كافٍ');
    expect(isolateIfForeign('Insufficient funds', false)).toBe('Insufficient funds');
    expect(isolateIfForeign('Insufficient funds', true)).toBe('\u2068Insufficient funds\u2069');
  });
});

describe('numbers inside Arabic text', () => {
  it('isolates a unit or document number in Arabic only', () => {
    expect(ltrIn('ar', 'V1')).toBe(ltr('V1'));
    expect(ltrIn('en', 'V1')).toBe('V1');
    expect(ltrIn('ar', '')).toBe('');
    expect(ltrIn('ar', '000123')).toBe(ltr('000123'));
    // An Arabic name stays as it is.
    expect(ltrIn('ar', 'سارة خليل')).toBe('سارة خليل');
  });

  it('writes a percentage one way, number then %, kept together in Arabic', () => {
    expect(percentText(72, 'ar')).toBe(ltr('72%'));
    expect(percentText(72, 'en')).toBe('72%');
  });

  it('keeps the minus of a negative Arabic amount in front, and leaves the rest as it is', () => {
    expect(signedIn('ar', '-5,075 درهم')).toBe(`${ltr('-5,075')} درهم`);
    expect(signedIn('ar', '5,075 درهم')).toBe('5,075 درهم');
    expect(signedIn('en', 'AED -5,075')).toBe('AED -5,075');
  });
});
