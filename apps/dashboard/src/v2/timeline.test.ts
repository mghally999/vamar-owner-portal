import { describe, expect, it } from 'vitest';
import { interpolate } from '@vamar/shared';
import { v2Messages, type V2MessageKey } from './messages';
import { timelineDetail, timelineTitle } from './shared';
import { timelineEntries } from './test-fixtures';
import type { TimelineEntry } from './types';

const tr = (lang: 'ar' | 'en') => (k: V2MessageKey, vars?: Record<string, string | number>) =>
  interpolate(v2Messages[lang][k], vars);

function expenseEntry(): TimelineEntry {
  const e = timelineEntries().find((x) => x.kind === 'expense');
  if (!e) throw new Error('no expense fixture');
  return e;
}
const expense = expenseEntry();
const fixed: TimelineEntry = {
  ...expense,
  titleAr: 'expense_fixed',
  titleEn: 'Internet and intercom subscription',
  detailAr: 'اشتراك الإنترنت والاتصال الداخلي',
  detailEn: '',
};

describe('unit history entries', () => {
  it('names an expense in the page language', () => {
    expect(timelineTitle(fixed, tr('ar'), 'ar')).toBe(
      interpolate(v2Messages.ar.tl_expense_fixed, { name: 'اشتراك الإنترنت والاتصال الداخلي' }),
    );
    expect(timelineTitle(fixed, tr('ar'), 'ar')).not.toMatch(/Internet/);
    expect(timelineTitle(fixed, tr('en'), 'en')).toBe(
      'Fixed expense: Internet and intercom subscription',
    );
  });

  it('never shows the Arabic reason on the English detail line', () => {
    // Without an invoice number there is no detail, in either language.
    expect(timelineDetail(fixed, 'en')).toBe('');
    expect(timelineDetail(fixed, 'ar')).toBe('');
    expect(timelineDetail(expense, 'en')).toBe('CB-2026-1');
  });

  it('reads the other kinds by what their fields hold', () => {
    const [status] = timelineEntries();
    if (!status) throw new Error('no fixture');
    // The reason, never the previous status code.
    expect(timelineDetail(status, 'en')).toBe('Repainting');
    const share: TimelineEntry = {
      ...status,
      kind: 'ownership',
      titleAr: 'ownership_from',
      titleEn: 'Mona Saeed',
      detailAr: 'منى سعيد',
      detailEn: '5000',
    };
    expect(timelineDetail(share, 'en')).toBe('50%');
    expect(timelineTitle(share, tr('ar'), 'ar')).toContain('منى سعيد');
    const opened: TimelineEntry = {
      ...status,
      kind: 'dispute',
      titleAr: 'dispute_opened',
      titleEn: 'DSP-7',
      detailAr: 'rent_arrears',
      detailEn: '',
    };
    expect(timelineDetail(opened, 'en')).not.toContain('_');
  });
});
