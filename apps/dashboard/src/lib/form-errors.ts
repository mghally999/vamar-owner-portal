/**
 * Validation messages in the page's language. zod's own messages ("Too small: expected string to
 * have >=1 characters", "Phone must be in E.164 format...") are English developer text; forms and
 * the import dry run show these translated field messages instead.
 */
import type { FieldError } from 'react-hook-form';
import type { MessageKey } from './messages';

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** What the field holds, when the issue code alone does not say what to ask for. */
export type FieldKind = 'text' | 'phone' | 'email' | 'number' | 'choice' | 'date';

/**
 * A zod issue, as safeParse reports it or as react-hook-form keeps it (the code as `type`), with
 * the field's value as `input` when the caller has it.
 */
export interface IssueLike {
  code: string;
  path?: readonly PropertyKey[];
  origin?: string;
  expected?: string;
  input?: unknown;
}

/** The field kind from its key, for issues that carry no hint (the import columns). */
export function kindOfField(key: string): FieldKind {
  const k = key.toLowerCase();
  if (k.includes('phone')) return 'phone';
  if (k.includes('email')) return 'email';
  if (k.endsWith('date')) return 'date';
  if (k === 'type' || k === 'preferredlang' || k === 'role' || k === 'status') return 'choice';
  if (
    k === 'bedrooms' ||
    k === 'sizesqft' ||
    k.endsWith('fils') ||
    k.endsWith('count') ||
    k.endsWith('year')
  )
    return 'number';
  return 'text';
}

/** The message for one issue on a field of this kind. */
export function issueMessageKey(issue: IssueLike, kind: FieldKind = 'text'): MessageKey {
  // Only an issue that carries the value can tell an empty field from a wrong one.
  const empty =
    'input' in issue && (issue.input === undefined || issue.input === null || issue.input === '');
  if (empty) return 'form_required';
  if (kind === 'phone') return 'form_phoneInvalid';
  if (kind === 'email') return 'login_emailInvalid';
  if (kind === 'date') return 'form_dateInvalid';
  if (kind === 'choice') return 'form_choiceInvalid';
  if (kind === 'number') return 'form_numberInvalid';
  switch (issue.code) {
    case 'too_small':
      return 'form_required';
    case 'too_big':
      return 'form_tooLong';
    case 'invalid_value':
      return 'form_choiceInvalid';
    default:
      return 'form_invalid';
  }
}

/** A react-hook-form field error (from zodResolver) in words, or undefined when the field is fine. */
export function fieldError(
  err: FieldError | undefined,
  t: T,
  kind: FieldKind = 'text',
): string | undefined {
  if (!err) return undefined;
  return t(issueMessageKey({ code: err.type }, kind));
}
