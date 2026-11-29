import { describe, expect, it } from 'vitest';
import type { PlainDate } from './shared';
import { formatDateRange } from './date-range';

const d = (s: string) => s as PlainDate;

describe('a date range', () => {
  it('says the shared month and year once, in both languages', () => {
    expect(formatDateRange(d('2026-11-23'), d('2026-11-29'), 'en')).toBe('23–29 Nov 2026');
    expect(formatDateRange(d('2026-11-23'), d('2026-11-29'), 'ar')).toBe('23–29 نوفمبر 2026');
  });

  it('says the shared year once across a month end', () => {
    expect(formatDateRange(d('2026-11-30'), d('2026-12-06'), 'en')).toBe('30 Nov – 6 Dec 2026');
    expect(formatDateRange(d('2026-11-30'), d('2026-12-06'), 'ar')).toBe(
      '30 نوفمبر – 6 ديسمبر 2026',
    );
  });

  it('keeps both years across a year end, and one date for one day', () => {
    expect(formatDateRange(d('2026-12-28'), d('2027-01-03'), 'en')).toBe(
      '28 Dec 2026 – 3 Jan 2027',
    );
    expect(formatDateRange(d('2026-12-28'), d('2026-12-28'), 'en')).toBe('28 Dec 2026');
  });
});
