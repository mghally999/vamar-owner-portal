import { describe, expect, it } from 'vitest';
import { isolateIfForeign, ltr, textDirection } from './bidi';

describe('ltr', () => {
  it('wraps the run in a left-to-right isolate and keeps it intact', () => {
    expect(ltr('+971500000001')).toBe('⁦+971500000001⁩');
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
    expect(isolateIfForeign('رصيد غير كافٍ', false)).toBe('⁨رصيد غير كافٍ⁩');
    expect(isolateIfForeign('رصيد غير كافٍ', true)).toBe('رصيد غير كافٍ');
    expect(isolateIfForeign('Insufficient funds', false)).toBe('Insufficient funds');
    expect(isolateIfForeign('Insufficient funds', true)).toBe('⁨Insufficient funds⁩');
  });
});
