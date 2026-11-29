import { describe, expect, it } from 'vitest';
import { interpolate } from '@vamar/shared';
import { ApiRequestError } from './api';
import { apiErrorText } from './api-errors';
import { messages, type MessageKey } from './messages';

const tr = (lang: 'ar' | 'en') => (k: MessageKey, vars?: Record<string, string | number>) =>
  interpolate(messages[lang][k], vars);
const text = (e: unknown, lang: 'ar' | 'en', fallback?: string) =>
  apiErrorText(e, lang, tr(lang), fallback);

describe('apiErrorText', () => {
  it('translates a specific code; English keeps the API wording when it has one', () => {
    const e = new ApiRequestError(
      422,
      'grid_incomplete',
      'Every cheque needs an amount, number and bank',
    );
    expect(text(e, 'ar')).toBe(messages.ar.apiError_gridIncomplete);
    expect(text(e, 'en')).toBe('Every cheque needs an amount, number and bank');
    expect(text(new ApiRequestError(422, 'grid_incomplete', ''), 'en')).toBe(
      messages.en.apiError_gridIncomplete,
    );
    const moved = new ApiRequestError(409, 'invalid_transition', 'Cheque is cancelled');
    expect(text(moved, 'ar')).toBe(messages.ar.apiError_invalidTransition);
  });

  it('translates a known message of a general code', () => {
    const e = new ApiRequestError(409, 'conflict', 'Only draft contracts can be activated');
    expect(text(e, 'ar')).toBe(messages.ar.apiError_onlyDraftActivates);
    // A message written in both languages is matched by its English part.
    const both = new ApiRequestError(
      422,
      'validation',
      'Write a message or attach a file · اكتب رسالة أو أرفق ملفاً',
    );
    expect(text(both, 'ar')).toBe(messages.ar.apiError_emptyMessage);
  });

  it('falls back to the code wording in Arabic and keeps an unknown English message', () => {
    const e = new ApiRequestError(409, 'conflict', 'Something new the API says');
    expect(text(e, 'ar')).toBe(messages.ar.error_conflict);
    expect(text(e, 'en')).toBe('Something new the API says');
    const v = new ApiRequestError(422, 'validation', 'Unknown cheque seq 3');
    expect(text(v, 'ar')).toBe(messages.ar.apiError_validation);
    const odd = new ApiRequestError(418, 'teapot', 'Short and stout');
    expect(text(odd, 'ar')).toBe(messages.ar.error_generic);
    expect(text(new ApiRequestError(403, 'other', 'No'), 'ar')).toBe(messages.ar.error_forbidden);
    // A response without a JSON body never shows its status text.
    expect(text(new ApiRequestError(502, 'http_error', 'Bad Gateway'), 'en')).toBe(
      messages.en.error_generic,
    );
  });

  it('shows the fallback for anything that is not an API refusal', () => {
    expect(text(new TypeError('Failed to fetch'), 'ar')).toBe(messages.ar.error_generic);
    expect(text(new TypeError('Failed to fetch'), 'en', 'Not sent')).toBe('Not sent');
  });

  it('has an Arabic message for every mapped key, without dashes', () => {
    const keys = Object.keys(messages.en).filter((k) => k.startsWith('apiError_')) as MessageKey[];
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) {
      expect(messages.ar[k]).toMatch(/[\u0600-\u06ff]/);
      for (const lang of ['ar', 'en'] as const)
        expect(messages[lang][k]).not.toMatch(/[-\u2013\u2014]/);
    }
  });
});
