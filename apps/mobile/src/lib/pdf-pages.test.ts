import { describe, expect, it } from 'vitest';
import { pageSlices } from './pdf-pages';

const PAGE = 1122;
const MARGIN = 28;

describe('cutting a drawn statement into A4 pages', () => {
  it('keeps a short statement on one page', () => {
    expect(pageSlices(800, PAGE, [100, 200], MARGIN)).toEqual([{ top: 0, height: 800, padTop: 0 }]);
  });

  it('cuts at the last row top that fits, with margins on the pages after the first', () => {
    // Rows every 31 px from 300.
    const rows = Array.from({ length: 100 }, (_, i) => 300 + i * 31);
    const slices = pageSlices(3400, PAGE, rows, MARGIN);
    // Page one: room for 1122 - 28 = 1094 px; the last row top at or before it is 1075.
    expect(slices[0]).toEqual({ top: 0, height: 1075, padTop: 0 });
    // Page two starts there, under a top margin: room for 1122 - 56 = 1066 px, up to 2141.
    expect(slices[1]).toEqual({ top: 1075, height: 2129 - 1075, padTop: MARGIN });
    // Every slice starts where the last ended, and together they cover the whole statement.
    for (let i = 1; i < slices.length; i += 1)
      expect(slices[i]!.top).toBe(slices[i - 1]!.top + slices[i - 1]!.height);
    const last = slices.at(-1)!;
    expect(last.top + last.height).toBe(3400);
    for (const s of slices) expect(s.padTop + s.height).toBeLessThanOrEqual(PAGE - MARGIN);
  });

  it('cuts where the page ends when no row starts in its lower two thirds', () => {
    // One block from 50 to 3000 with nothing to cut at inside it.
    const slices = pageSlices(3000, PAGE, [50], MARGIN);
    expect(slices[0]).toEqual({ top: 0, height: PAGE - MARGIN, padTop: 0 });
    expect(slices[1]!.top).toBe(PAGE - MARGIN);
  });

  it('ignores break points outside the statement and repeated ones', () => {
    expect(pageSlices(1500, PAGE, [-5, 0, 900, 900.4, 1500, 9000], MARGIN)).toEqual([
      { top: 0, height: 900, padTop: 0 },
      { top: 900, height: 600, padTop: MARGIN },
    ]);
  });
});
