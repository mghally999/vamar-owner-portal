/**
 * A cheque event's stored note: staff text plus system facts written in English ("Bank date
 * 2026-11-10", "Admin correction: ..."), joined by " | " (apps/api/src/services/cheques.ts). The
 * cheque page printed it as stored, English and ISO date included, on the Arabic page. This takes
 * it apart as the owner API's `ownerChequeNote` (apps/api/src/services/records.ts) does, so the
 * facts are worded in the page language; the staff text stays as it was written.
 */
export interface ChequeNoteParts {
  text: string;
  /** The bank's date of the step (YYYY-MM-DD), when staff gave one. */
  bankDate: string | null;
  /** The reason of an admin correction of a final status. */
  correction: string | null;
}

const BANK_DATE = /^Bank date (\d{4}-\d{2}-\d{2})$/;
const CORRECTION = /^Admin correction: ([\s\S]*)$/;

export function splitChequeNote(note: string): ChequeNoteParts {
  let bankDate: string | null = null;
  let correction: string | null = null;
  const rest: string[] = [];
  for (const part of note.split(' | ')) {
    const date = BANK_DATE.exec(part);
    const fix = CORRECTION.exec(part);
    if (date) bankDate = date[1] ?? null;
    else if (fix) correction = fix[1] ?? null;
    else rest.push(part);
  }
  return { text: rest.join(' | '), bankDate, correction };
}
