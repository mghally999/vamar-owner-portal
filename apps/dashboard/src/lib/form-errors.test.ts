import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createOwnerSchema } from '@vamar/shared';
import { fieldError, issueMessageKey, kindOfField } from './form-errors';
import { messages, type MessageKey } from './messages';

const tEn = (k: MessageKey) => messages.en[k];

describe('form errors', () => {
  it('maps each zod issue to a translated field message', () => {
    expect(issueMessageKey({ code: 'too_small' })).toBe('form_required');
    expect(issueMessageKey({ code: 'too_big' })).toBe('form_tooLong');
    expect(issueMessageKey({ code: 'invalid_value' })).toBe('form_choiceInvalid');
    expect(issueMessageKey({ code: 'custom' })).toBe('form_invalid');
    expect(issueMessageKey({ code: 'invalid_format' }, 'phone')).toBe('form_phoneInvalid');
    expect(issueMessageKey({ code: 'custom' }, 'phone')).toBe('form_phoneInvalid');
    expect(issueMessageKey({ code: 'invalid_format' }, 'email')).toBe('login_emailInvalid');
    expect(issueMessageKey({ code: 'invalid_union' }, 'number')).toBe('form_numberInvalid');
    // An empty value is a missing field whatever its kind.
    expect(issueMessageKey({ code: 'invalid_format', input: '' }, 'phone')).toBe('form_required');
  });

  it('reads the field kind from an import column key', () => {
    expect(kindOfField('phoneE164')).toBe('phone');
    expect(kindOfField('tenantPhone')).toBe('phone');
    expect(kindOfField('email')).toBe('email');
    expect(kindOfField('bedrooms')).toBe('number');
    expect(kindOfField('handoverDate')).toBe('date');
    expect(kindOfField('preferredLang')).toBe('choice');
    expect(kindOfField('nameAr')).toBe('text');
  });

  it('never shows zod English text for the owner form', () => {
    const r = createOwnerSchema.safeParse({ nameAr: '', nameEn: 'x', phoneE164: '+971' });
    expect(r.success).toBe(false);
    const codes = new Map(r.error?.issues.map((i) => [String(i.path[0]), i.code]));
    expect(fieldError({ type: codes.get('nameAr') ?? '' }, tEn)).toBe('This field is required.');
    expect(fieldError({ type: codes.get('phoneE164') ?? '' }, tEn, 'phone')).toBe(
      messages.en.form_phoneInvalid,
    );
    expect(fieldError(undefined, tEn)).toBeUndefined();
    expect(
      fieldError({ type: z.string().max(1).safeParse('ab').error?.issues[0]?.code ?? '' }, tEn),
    ).toBe(messages.en.form_tooLong);
  });

  it('writes the new messages without dashes in both languages', () => {
    const keys = Object.keys(messages.en).filter((k) => k.startsWith('form_')) as MessageKey[];
    expect(keys.length).toBeGreaterThan(5);
    for (const k of keys)
      for (const lang of ['ar', 'en'] as const)
        expect(messages[lang][k]).not.toMatch(/[-\u2013\u2014]/);
  });
});
