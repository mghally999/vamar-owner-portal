/**
 * Where a long page drawn as one picture is cut into A4 pages (html-pdf.web.ts). A cut falls on
 * the top of a table row, a heading or a block, so no line of text is split between two pages;
 * pages after the first get a top margin of their own, and every page keeps a bottom margin.
 */

export interface PageSlice {
  /** Where the slice starts in the drawn document, in CSS pixels. */
  top: number;
  height: number;
  /** White space above the slice on its page (the first page has the document's own margin). */
  padTop: number;
}

/**
 * Slices of `totalPx` for pages `pagePx` tall, cutting at the last of `breaks` (tops of rows and
 * blocks) that fits. A cut that would leave a page less than a third full is not taken: a block
 * taller than that is cut where the page ends instead.
 */
export function pageSlices(
  totalPx: number,
  pagePx: number,
  breaks: readonly number[],
  marginPx: number,
): PageSlice[] {
  const total = Math.max(1, Math.ceil(totalPx));
  const cuts = [...new Set(breaks.map((b) => Math.round(b)))]
    .filter((b) => b > 0 && b < total)
    .sort((a, b) => a - b);
  const slices: PageSlice[] = [];
  let top = 0;
  while (top < total) {
    const padTop = slices.length === 0 ? 0 : marginPx;
    const room = Math.max(1, pagePx - padTop - marginPx);
    const limit = top + room;
    if (limit >= total) {
      slices.push({ top, height: total - top, padTop });
      break;
    }
    let cut = limit;
    for (const b of cuts) {
      if (b > limit) break;
      if (b - top >= room / 3) cut = b;
    }
    slices.push({ top, height: cut - top, padTop });
    top = cut;
  }
  return slices;
}
