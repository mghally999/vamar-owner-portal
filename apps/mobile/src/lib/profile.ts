/** The owner's own details as Settings shows them (read only; Vamar changes them). */

/** An IBAN in groups of four, as banks print it: "AE07 0331 2345 6789 0123 456". */
export function groupIban(iban: string): string {
  return iban
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1 ');
}

/** A value worth a line: set, and not only blank space. */
export function present(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}
