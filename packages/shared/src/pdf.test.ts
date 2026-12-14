import { describe, expect, it } from 'vitest';
import { a4PageHeightPx, jpegPagesToPdf } from './pdf.js';

/** A JPEG-looking byte run: the writer copies bytes as they are and checks only the marker. */
const jpeg = (n: number) =>
  Uint8Array.from([0xff, 0xd8, ...Array.from({ length: n }, (_, i) => i % 251), 0xff, 0xd9]);
const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('jpegPagesToPdf', () => {
  it('writes one A4 page per image with a cross-reference table that points at every object', () => {
    const pdf = jpegPagesToPdf([
      { jpeg: jpeg(50), widthPx: 1240, heightPx: a4PageHeightPx(1240) },
      { jpeg: jpeg(20), widthPx: 1240, heightPx: 300 },
    ]);
    const text = latin1(pdf);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text.match(/\/Type \/Page /g)).toHaveLength(2);
    expect(text.match(/\/Filter \/DCTDecode \/Length (\d+)/g)).toEqual([
      '/Filter /DCTDecode /Length 54',
      '/Filter /DCTDecode /Length 24',
    ]);

    const startxref = Number(/startxref\n(\d+)\n/.exec(text)?.[1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const rows = text
      .slice(startxref)
      .split('\n')
      .slice(3, 3 + 8);
    rows.forEach((row, i) => {
      const at = Number(row.slice(0, 10));
      expect(text.slice(at, at + `${String(i + 1)} 0 obj`.length)).toBe(`${String(i + 1)} 0 obj`);
    });

    // The short last page is drawn at the top of its A4 page, not stretched.
    expect(text).toContain(
      `q 595.28 0 0 ${((595.28 * 300) / 1240).toFixed(2)} 0 ${(841.89 - (595.28 * 300) / 1240).toFixed(2)} cm /Im0 Do Q`,
    );
  });

  it('refuses no pages, empty sizes and bytes that are not a JPEG', () => {
    expect(() => jpegPagesToPdf([])).toThrow();
    expect(() => jpegPagesToPdf([{ jpeg: jpeg(4), widthPx: 0, heightPx: 10 }])).toThrow();
    expect(() => jpegPagesToPdf([{ jpeg: jpeg(4), widthPx: 10.5, heightPx: 10 }])).toThrow();
    expect(() =>
      jpegPagesToPdf([
        { jpeg: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]), widthPx: 10, heightPx: 10 },
      ]),
    ).toThrow();
  });

  it('A4 page height for a width keeps the A4 proportions', () => {
    expect(a4PageHeightPx(1240)).toBe(1753);
  });
});
