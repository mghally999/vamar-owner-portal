/**
 * A PDF file made of page images, so a report downloads as a real file instead of going through
 * the print dialog. The browser draws the page (its own Arabic shaping and fonts) into a canvas,
 * the canvas gives JPEG bytes, and this writes them as A4 pages. No library: a PDF holding JPEG
 * images is a few objects and a cross-reference table.
 */

/** One page: JPEG bytes and the image's size in pixels. */
export interface PdfPageImage {
  jpeg: Uint8Array;
  widthPx: number;
  heightPx: number;
}

/** A4 in PDF points (1/72 inch). */
export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;

/** Height in pixels of one A4 page for an image this many pixels wide. */
export function a4PageHeightPx(widthPx: number): number {
  return Math.floor((widthPx * A4_HEIGHT_PT) / A4_WIDTH_PT);
}

const encoder = new TextEncoder();

/** PDF bytes with one A4 page per image, each drawn full width from the top of its page. */
export function jpegPagesToPdf(pages: readonly PdfPageImage[]): Uint8Array {
  if (pages.length === 0) throw new Error('A PDF needs at least one page');
  for (const p of pages) {
    if (!Number.isInteger(p.widthPx) || !Number.isInteger(p.heightPx))
      throw new Error('Page size must be whole pixels');
    if (p.widthPx <= 0 || p.heightPx <= 0) throw new Error('Page size must be positive');
    if (p.jpeg[0] !== 0xff || p.jpeg[1] !== 0xd8) throw new Error('Page image must be a JPEG');
  }

  const chunks: Uint8Array[] = [];
  let length = 0;
  const offsets: number[] = [];
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (num: number, body: string) => {
    offsets[num] = length;
    push(`${String(num)} 0 obj\n${body}\nendobj\n`);
  };

  // Objects: 1 catalog, 2 page tree, then per page: page, contents, image.
  const pageNum = (i: number) => 3 + i * 3;
  push('%PDF-1.4\n%âãÏÓ\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(
    2,
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${String(pageNum(i))} 0 R`).join(' ')}] /Count ${String(pages.length)} >>`,
  );
  pages.forEach((p, i) => {
    const n = pageNum(i);
    const drawnHeight = Math.min(A4_HEIGHT_PT, (A4_WIDTH_PT * p.heightPx) / p.widthPx);
    const w = A4_WIDTH_PT.toFixed(2);
    const h = drawnHeight.toFixed(2);
    const y = (A4_HEIGHT_PT - drawnHeight).toFixed(2);
    object(
      n,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH_PT.toFixed(2)} ${A4_HEIGHT_PT.toFixed(2)}] ` +
        `/Resources << /XObject << /Im0 ${String(n + 2)} 0 R >> >> /Contents ${String(n + 1)} 0 R >>`,
    );
    const content = `q ${w} 0 0 ${h} 0 ${y} cm /Im0 Do Q`;
    object(n + 1, `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`);
    offsets[n + 2] = length;
    push(
      `${String(n + 2)} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${String(p.widthPx)} ` +
        `/Height ${String(p.heightPx)} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${String(p.jpeg.length)} >>\nstream\n`,
    );
    push(p.jpeg);
    push('\nendstream\nendobj\n');
  });

  const count = 3 + pages.length * 3;
  const xrefAt = length;
  let xref = `xref\n0 ${String(count)}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i += 1) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${String(count)} /Root 1 0 R >>\nstartxref\n${String(xrefAt)}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
