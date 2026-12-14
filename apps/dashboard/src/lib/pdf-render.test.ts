// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportPdf, REPORT_CSS, reportBody, type ExportSheet } from './export';
import { MARGIN, measureReport, pageSlices, renderReportPdf, SCALE } from './pdf-render';

/** A tiny JPEG as far as the PDF writer checks: the SOI marker, then EOI. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

const sheets = (rows: number): ExportSheet[] => [
  {
    name: 'الملخص الشهري',
    rows: [
      ['الشهر', 'المحصَّل'],
      ...Array.from({ length: rows }, (_, i) => [`أكتوبر ${String(i)}`, 1500 + i]),
    ],
  },
];

/** The SVG documents drawn, decoded from their data: URLs. */
let drawn: string[];
let drawImage: ReturnType<typeof vi.fn>;
let toBlob: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  drawn = [];
  drawImage = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Promise.resolve(
        url.endsWith('.woff2')
          ? new Response(new Blob([`font:${url}`]))
          : new Response('', { status: 404 }),
      ),
    ),
  );
  // jsdom draws nothing: an image "loads" as soon as it gets its source.
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(v: string) {
      drawn.push(decodeURIComponent(v.slice(v.indexOf(',') + 1)));
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal('Image', FakeImage);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillStyle: '',
    fillRect: vi.fn(),
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  toBlob = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation((cb: BlobCallback) => {
      cb(new Blob([JPEG], { type: 'image/jpeg' }));
    });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Lays the report out as rows 30 px tall under a 60 px heading block. */
function fakeLayout(rows: number) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, height: bottom - top, left: 0, right: 700, width: 700 }) as DOMRect;
    if (this.classList.contains('report')) return rect(0, 60 + 30 * (rows + 1));
    if (this.tagName === 'TR') {
      const index = Array.from(this.closest('table')?.querySelectorAll('tr') ?? []).indexOf(
        this as HTMLTableRowElement,
      );
      return rect(60 + 30 * index, 60 + 30 * (index + 1));
    }
    return rect(0, this.tagName === 'H1' ? 24 : this.tagName === 'P' ? 40 : 60);
  });
}

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

describe('report PDF drawing', () => {
  it('cuts pages under whole rows, and a row taller than a page at the page end', () => {
    expect(pageSlices(100, [40, 80], 1000)).toEqual([[0, 100]]);
    expect(pageSlices(2500, [400, 900, 1100, 1950, 1900, 2500], 1000)).toEqual([
      [0, 900],
      [900, 1900],
      [1900, 2500],
    ]);
    expect(pageSlices(2200, [2200], 1000)).toEqual([
      [0, 1000],
      [1000, 2000],
      [2000, 2200],
    ]);
  });

  it('measures the report away from the page and removes what it laid out', () => {
    fakeLayout(3);
    const before = document.body.childElementCount;
    const { height, breaks } = measureReport(REPORT_CSS, reportBody('T', 'S', sheets(3)), 'rtl');
    expect(height).toBe(180);
    expect(breaks).toEqual([24, 40, 60, 90, 120, 150, 180]);
    expect(document.body.childElementCount).toBe(before);
  });

  it('draws an Arabic report with the app font inside the picture into one A4 page', async () => {
    const bytes = await renderReportPdf(
      REPORT_CSS,
      reportBody('تقرير', 'أكتوبر', sheets(2)),
      'rtl',
    );
    const text = pdfText(bytes);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.match(/\/Type \/Page /g)).toHaveLength(1);
    expect(drawn).toHaveLength(1);
    const svg = drawn[0] ?? '';
    expect(svg).toContain('<foreignObject');
    expect(svg).toContain('dir="rtl" lang="ar"');
    expect(svg).toContain('<h1>تقرير</h1>');
    // Both weights inlined as data: URLs, since a picture cannot load the font files itself.
    expect(svg.match(/@font-face\{font-family:Almarai/g)).toHaveLength(2);
    expect(svg).toContain('src:url(data:font/woff2;base64,');
    expect(fetch).toHaveBeenCalledWith('/fonts/Almarai-Regular.woff2');
    expect(fetch).toHaveBeenCalledWith('/fonts/Almarai-Bold.woff2');
    // Twice the CSS size, below the top margin, on a white page.
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, MARGIN * SCALE, 794 * SCALE, 2);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.92);
  });

  it('spreads a long report over several pages, each a window onto its part', async () => {
    fakeLayout(95);
    const bytes = await renderReportPdf(REPORT_CSS, reportBody('T', 'S', sheets(95)), 'ltr');
    // 60 + 30 x 96 = 2,940 px of report and 1,046 px of room on a page: pages end under the
    // rows at 1,020 and 2,040 px.
    expect(pdfText(bytes).match(/\/Type \/Page /g)).toHaveLength(3);
    expect(drawn).toHaveLength(3);
    const windows = drawn.map((svg) => /viewBox="0 (\d+) 794 (\d+)"/.exec(svg)?.slice(1));
    expect(windows).toEqual([
      ['0', '1020'],
      ['1020', '1020'],
      ['2040', '900'],
    ]);
    // Each page starts where the one before ended, under a whole row.
    expect(Number(windows[1]?.[0])).toBe(Number(windows[0]?.[1]));
    expect((Number(windows[1]?.[0]) - 60) % 30).toBe(0);
  });

  it('lays a report with a table too wide for the page out wider and draws it smaller', async () => {
    // At 794 px the table keeps 1,000 px (its columns' minimum); laid out 1,076 px wide (with
    // both margins) it fits.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const width = this.tagName === 'TABLE' ? 1000 : 700;
      return { top: 0, bottom: 1, height: 1, left: 0, right: width, width } as DOMRect;
    });
    await renderReportPdf(REPORT_CSS, reportBody('T', 'S', sheets(2)), 'ltr');
    const svg = drawn[0] ?? '';
    expect(svg).toContain('viewBox="0 0 1076 1"');
    expect(svg).toContain('width:1076px');
    // Still drawn across the full page width.
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, MARGIN * SCALE, 794 * SCALE, 1);
  });

  it('gives the print view when the browser will not read the canvas back', async () => {
    toBlob.mockImplementation(() => {
      throw new DOMException('The canvas has been tainted', 'SecurityError');
    });
    const win = { addEventListener: vi.fn(), focus: vi.fn(), print: vi.fn() };
    const open = vi.fn(() => win);
    vi.stubGlobal('open', open);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:print'),
      revokeObjectURL: vi.fn(),
    });
    await expect(exportPdf('r.pdf', 'T', 'S', sheets(1), 'rtl')).resolves.toBe('printed');
    expect(open).toHaveBeenCalledWith('blob:print', '_blank', 'width=900,height=700');
  });

  it('fetches the font again after a failed download', async () => {
    // A fresh module: the fonts fetched by the tests above are kept for the whole visit.
    vi.resetModules();
    const fresh = await import('./pdf-render');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.resolve(new Response('', { status: 503 }))),
    );
    const body = reportBody('T', 'S', sheets(1));
    await expect(fresh.renderReportPdf(REPORT_CSS, body, 'ltr')).rejects.toThrow(/Font/);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.resolve(new Response(new Blob(['font'])))),
    );
    await expect(fresh.renderReportPdf(REPORT_CSS, body, 'ltr')).resolves.toBeInstanceOf(
      Uint8Array,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
