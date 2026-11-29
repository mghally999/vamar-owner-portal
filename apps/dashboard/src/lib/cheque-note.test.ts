import { describe, expect, it } from 'vitest';
import { splitChequeNote } from './cheque-note';

describe('splitChequeNote', () => {
  it('takes the bank date and an admin correction out of the stored note', () => {
    expect(
      splitChequeNote('Called the tenant | Admin correction: Wrong cheque | Bank date 2026-11-10'),
    ).toEqual({ text: 'Called the tenant', bankDate: '2026-11-10', correction: 'Wrong cheque' });
    expect(splitChequeNote('Bank date 2026-11-10')).toEqual({
      text: '',
      bankDate: '2026-11-10',
      correction: null,
    });
    // Staff text that only looks similar stays as it was written.
    expect(splitChequeNote('Bank date unknown | a | b')).toEqual({
      text: 'Bank date unknown | a | b',
      bankDate: null,
      correction: null,
    });
  });
});
