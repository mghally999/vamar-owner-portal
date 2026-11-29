import { describe, expect, it } from 'vitest';
import { messages, type MessageKey } from './messages';
import { pluralForm } from './plural';

describe('plural forms', () => {
  it('follows the Arabic rules', () => {
    expect(
      [0, 1, 2, 3, 10, 11, 99, 100, 101, 102, 103, 111].map((n) => pluralForm(n, 'ar')),
    ).toEqual([
      'other',
      'one',
      'two',
      'few',
      'few',
      'many',
      'many',
      'other',
      'other',
      'other',
      'few',
      'many',
    ]);
  });

  it('follows the English rules', () => {
    expect([0, 1, 2, 11].map((n) => pluralForm(n, 'en'))).toEqual([
      'other',
      'one',
      'other',
      'other',
    ]);
  });

  it('has every Arabic form for each counted text', () => {
    for (const base of ['calendar_items', 'props_units', 'home_disputes', 'home_workOrders']) {
      for (const form of ['one', 'two', 'few', 'many'])
        expect(messages.ar[`${base}_${form}` as MessageKey], `${base}_${form}`).toBeTruthy();
    }
  });
});
