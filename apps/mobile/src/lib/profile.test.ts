import { describe, expect, it } from 'vitest';
import { groupIban, present } from './profile';

describe('the owner profile', () => {
  it('prints an IBAN in groups of four, upper case, whatever spacing it was stored with', () => {
    expect(groupIban('AE070331234567890123456')).toBe('AE07 0331 2345 6789 0123 456');
    expect(groupIban(' ae07 0331234567890123456 ')).toBe('AE07 0331 2345 6789 0123 456');
    expect(groupIban('AE07033123456789012345')).toBe('AE07 0331 2345 6789 0123 45');
    expect(groupIban('AE070331')).toBe('AE07 0331');
  });

  it('shows only the details that are filled in', () => {
    expect(present('784-1990-1234567-1')).toBe(true);
    expect(present('')).toBe(false);
    expect(present('   ')).toBe(false);
    expect(present(null)).toBe(false);
    expect(present(undefined)).toBe(false);
  });
});
