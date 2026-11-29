/**
 * The API's refusals in the page's language. The API answers `{ error: { code, message } }` with
 * an English message, and Arabic pages showed it as it was. A refusal is now shown by its specific
 * code, or by a known message of a general code (`conflict`, `validation`), and otherwise by the
 * code's general wording. An English page keeps the API's own message where nothing here knows it.
 */
import { useCallback } from 'react';
import type { Lang } from '@vamar/shared';
import { ApiRequestError } from './api';
import { useI18n } from './i18n';
import type { MessageKey } from './messages';

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Codes that always mean one thing (apps/api/src/errors.ts). */
const CODE_KEYS: Partial<Record<string, MessageKey>> = {
  grid_incomplete: 'apiError_gridIncomplete',
  total_mismatch_needs_reason: 'apiError_totalMismatch',
  shares_invalid: 'apiError_sharesInvalid',
  invalid_transition: 'apiError_invalidTransition',
  approval_required: 'apiError_approvalRequired',
  rate_limited: 'apiError_rateLimited',
  payload_too_large: 'apiError_tooLarge',
  forbidden: 'error_forbidden',
  not_found: 'apiError_notFound',
  unauthorized: 'apiError_unauthorized',
};

/** Known messages of the general codes (apps/api/src/services), word for word. */
const MESSAGE_KEYS: Partial<Record<string, MessageKey>> = {
  'Only draft contracts can be activated': 'apiError_onlyDraftActivates',
  'Only draft contracts can change tenant, dates or rent': 'apiError_onlyDraftChanges',
  'The unit already has an active contract overlapping these dates': 'apiError_contractOverlap',
  'Only active or expired contracts can be renewed': 'apiError_renewState',
  'A renewal draft already exists for this contract': 'apiError_renewalExists',
  'Only active contracts can be terminated': 'apiError_terminateState',
  'Only upcoming cheques can be edited': 'apiError_chequeNotUpcoming',
  'Enter the cheque amount before changing its status': 'apiError_chequeNeedsAmount',
  'Cheques of a draft contract have no status yet': 'apiError_chequeDraftContract',
  'A replacement cheque is required when marking a cheque as replaced':
    'apiError_chequeNeedsReplacement',
  'A bounce reason is required': 'apiError_bounceReason',
  'A unit with this number already exists in the building': 'apiError_unitExists',
  'An owner with this phone number already exists': 'owner_phone_exists',
  'A staff user with this email already exists': 'apiError_staffExists',
  'Only a posted expense can be voided': 'apiError_voidNotPosted',
  'Expense is already void': 'apiError_alreadyVoid',
  'Only a draft can be deleted': 'apiError_onlyDraftDeletes',
  'Only a draft can be edited; void a posted expense and post a corrected copy':
    'apiError_onlyDraftEdits',
  'A unit expense needs a unit': 'apiError_needsUnit',
  'A unit rule needs a unit': 'apiError_needsUnit',
  'Recurring rules are for fixed costs': 'apiError_ruleFixedOnly',
  'The category is no longer active': 'apiError_categoryInactive',
  'The date cannot be in the future': 'apiError_futureDate',
  'Only images and PDF files are allowed': 'apiError_fileType',
  'File must be between 1 byte and 10 MB': 'apiError_fileSize',
  'Write a message or attach a file': 'apiError_emptyMessage',
  'One file per message': 'apiError_oneFile',
  'A cancelled work order stays cancelled; open a new one': 'apiError_workOrderCancelled',
  'This building already has that budget for the year; change it instead': 'apiError_budgetExists',
  'A bounced-cheque case needs at least one cheque': 'apiError_disputeNeedsCheque',
};

/** The general wording of a general code. */
const GENERAL_KEYS: Partial<Record<string, MessageKey>> = {
  conflict: 'error_conflict',
  validation: 'apiError_validation',
};

/** What to show for a failed request; anything that is not an API refusal shows `fallback`. */
export function apiErrorText(e: unknown, lang: Lang, t: T, fallback?: string): string {
  const generic = fallback ?? t('error_generic');
  if (!(e instanceof ApiRequestError)) return generic;
  // Some messages carry both languages ("English · عربي"): the English part is matched.
  const english = e.message.split(' · ')[0]?.trim() ?? '';
  const known = MESSAGE_KEYS[english];
  if (known) return t(known);
  // The API's English is often more precise than a code's wording ("Cheque is cancelled").
  if (lang === 'en' && english !== '' && e.code !== 'http_error') return english;
  const general =
    CODE_KEYS[e.code] ?? GENERAL_KEYS[e.code] ?? (e.status === 403 ? 'error_forbidden' : undefined);
  return general ? t(general) : generic;
}

/** `apiErrorText` in the page's language. */
export function useApiErrorText(): (e: unknown, fallback?: string) => string {
  const { lang, t } = useI18n();
  return useCallback(
    (e: unknown, fallback?: string) => apiErrorText(e, lang, t, fallback),
    [lang, t],
  );
}
