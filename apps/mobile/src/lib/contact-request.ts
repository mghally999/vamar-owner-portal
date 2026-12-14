/**
 * "Send a request" to Vamar: the owner picks a reason, maybe a unit, and writes a short note. The
 * request goes into the app's messages as a new thread (the staff inbox sees it), then, when Vamar
 * has a WhatsApp number, WhatsApp opens with the same request written out. The texts are in the
 * owner's language and carry no invisible direction marks: they are stored and sent as typed.
 */
import {
  MAX_THREAD_SUBJECT_LENGTH,
  normalizeMessageText,
  normalizeSubject,
  type Lang,
} from './shared';
import { messages, type MessageKey } from './messages';

export const REQUEST_REASONS = ['vacant', 'maintenance', 'contract', 'payment', 'other'] as const;
export type RequestReason = (typeof REQUEST_REASONS)[number];

/** The longest note the form takes: a short request, well under a message's limit. */
export const MAX_REQUEST_NOTE_LENGTH = 1000;

export function isRequestReason(v: string | undefined): v is RequestReason {
  return (REQUEST_REASONS as readonly string[]).includes(v ?? '');
}

export function reasonLabel(reason: RequestReason, lang: Lang): string {
  return messages[lang][`request_reason_${reason}` as MessageKey];
}

function text(lang: Lang, key: MessageKey, vars: Record<string, string>): string {
  let s = messages[lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export interface ContactRequest {
  reason: RequestReason;
  /** The unit as the owner sees it ("Oasis Tower 1204"), or null for none in particular. */
  unitLabel: string | null;
  note: string;
  lang: Lang;
}

/** The thread's subject: the reason, then the unit when one was chosen. */
export function requestSubject(r: ContactRequest): string {
  const parts = [reasonLabel(r.reason, r.lang), r.unitLabel].filter((p): p is string => !!p);
  return normalizeSubject(parts.join(' · ')).slice(0, MAX_THREAD_SUBJECT_LENGTH);
}

/** The first message: the owner's note, then the reason and the unit on lines of their own. */
export function requestBody(r: ContactRequest): string {
  const note = normalizeMessageText(r.note);
  const details = [
    text(r.lang, 'request_detail_reason', { reason: reasonLabel(r.reason, r.lang) }),
    ...(r.unitLabel ? [text(r.lang, 'request_detail_unit', { unit: r.unitLabel })] : []),
  ].join('\n');
  return note ? `${note}\n\n${details}` : details;
}

/** What WhatsApp opens with: who is writing, the reason, the unit and the note. */
export function whatsappText(r: ContactRequest, ownerName: string): string {
  const hello = text(r.lang, 'request_whatsapp_hello', { name: ownerName.trim() || '-' });
  return `${hello}\n${requestBody(r)}`;
}

/** The digits of a phone number as wa.me wants them (no +, spaces or dashes); '' when none. */
export function whatsappDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/\D/g, '');
}

/** A WhatsApp chat with the number, the message typed in; null when there is no number. */
export function whatsappUrl(phone: string | null | undefined, message?: string): string | null {
  const digits = whatsappDigits(phone);
  if (!digits) return null;
  return message
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${digits}`;
}
