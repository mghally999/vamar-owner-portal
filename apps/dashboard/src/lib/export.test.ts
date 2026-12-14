// @vitest-environment jsdom
import type * as Xlsx from 'xlsx';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportExcel, exportPdf, openPrintView, printHtml, reportBody, sheetNames } from './export';

const sheets = [
  {
    name: 'Summary',
    rows: [
      ['Month', 'Amount'],
      ['Oct 2026', 1500.5],
      ['Nov 2026', null],
    ],
  },
];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('exports', () => {
  it('builds a print view with escaped text and numeric cells', () => {
    const html = printHtml('Report <1>', 'Sub & title', sheets, 'rtl');
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('Report &lt;1&gt;');
    expect(html).toContain('Sub &amp; title');
    expect(html).toContain('<td class="num">1500.5</td>');
    expect(html).toContain('<td class="">Oct 2026</td>');
  });
  it('opens the print view in a new window and prints it when loaded', () => {
    const listeners: Record<string, () => void> = {};
    const win = {
      addEventListener: vi.fn((name: string, fn: () => void) => {
        listeners[name] = fn;
      }),
      focus: vi.fn(),
      print: vi.fn(),
    };
    vi.stubGlobal(
      'open',
      vi.fn(() => win),
    );
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:x'),
      revokeObjectURL: vi.fn(),
    });
    expect(openPrintView('T', 'S', sheets, 'ltr')).toBe(true);
    listeners['load']?.();
    expect(win.print).toHaveBeenCalledTimes(1);
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    expect(openPrintView('T', 'S', sheets, 'ltr')).toBe(false);
  });
  it('keeps the report body well-formed for drawing it as a picture', () => {
    const body = reportBody('A & B', "Owner's <statement>", sheets);
    expect(
      body.startsWith('<h1>A &amp; B</h1><p class="sub">Owner&#39;s &lt;statement&gt;</p>'),
    ).toBe(true);
    const doc = new DOMParser().parseFromString(
      `<div xmlns="http://www.w3.org/1999/xhtml">${body}</div>`,
      'application/xml',
    );
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.getElementsByTagName('tr')).toHaveLength(3);
  });
  it('downloads the PDF file under its name, without the print dialog', async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const render = vi.fn(async () => Promise.resolve(pdf));
    vi.doMock('./pdf-render', () => ({ renderReportPdf: render }));
    const open = vi.fn();
    vi.stubGlobal('open', open);
    let saved: Blob | null = null;
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn((b: Blob) => {
        saved = b;
        return 'blob:pdf';
      }),
      revokeObjectURL: vi.fn(),
    });
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
    await expect(
      exportPdf('vamar-x-2026-10-01-2026-10-31.pdf', 'T', 'S', sheets, 'rtl'),
    ).resolves.toBe('downloaded');
    expect(render).toHaveBeenCalledWith(
      expect.stringContaining('.report'),
      expect.stringContaining('<h1>T</h1>'),
      'rtl',
    );
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toBe('vamar-x-2026-10-01-2026-10-31.pdf');
    expect(clicked[0]?.getAttribute('href')).toBe('blob:pdf');
    expect((saved as Blob | null)?.type).toBe('application/pdf');
    expect(open).not.toHaveBeenCalled();
    vi.doUnmock('./pdf-render');
  });
  it('falls back to the print view when the PDF cannot be drawn, and says when that is blocked', async () => {
    vi.doMock('./pdf-render', () => ({
      renderReportPdf: () => Promise.reject(new DOMException('Tainted canvas', 'SecurityError')),
    }));
    const win = { addEventListener: vi.fn(), focus: vi.fn(), print: vi.fn() };
    vi.stubGlobal(
      'open',
      vi.fn(() => win),
    );
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:x'),
      revokeObjectURL: vi.fn(),
    });
    await expect(exportPdf('r.pdf', 'T', 'S', sheets, 'ltr')).resolves.toBe('printed');
    expect(window.open).toHaveBeenCalledTimes(1);
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    await expect(exportPdf('r.pdf', 'T', 'S', sheets, 'ltr')).resolves.toBe('blocked');
    vi.doUnmock('./pdf-render');
  });
  it('writes an Excel workbook with one sheet per table', async () => {
    const writeFile = vi.fn();
    vi.doMock('xlsx', () => ({
      utils: {
        book_new: () => ({ sheets: [] as string[] }),
        aoa_to_sheet: (rows: unknown[][]) => rows,
        book_append_sheet: (wb: { sheets: string[] }, _ws: unknown, name: string) => {
          wb.sheets.push(name);
        },
      },
      writeFile,
    }));
    await exportExcel('report.xlsx', sheets);
    expect(writeFile).toHaveBeenCalledWith({ sheets: ['Summary'] }, 'report.xlsx');
    vi.doUnmock('xlsx');
  });
  it('gives every sheet a name Excel accepts, unique and within 31 characters', () => {
    const names = sheetNames([
      'Expenses by category',
      'expenses by category',
      'Expenses by category',
      "'Q1: rent/fees [draft]?'",
      'History',
      '',
      'المصروفات حسب التصنيف والمباني والوحدات كلها',
      'المصروفات حسب التصنيف والمباني والوحدات كلها',
    ]);
    expect(names.slice(0, 6)).toEqual([
      'Expenses by category',
      'expenses by category (2)',
      'Expenses by category (3)',
      'Q1 rent fees draft',
      'History (2)',
      'Sheet 6',
    ]);
    for (const n of names) {
      expect(n.length).toBeLessThanOrEqual(31);
      expect(n).not.toMatch(/[\\/?*[\]:]|^'|'$/);
    }
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    expect(names[7]?.endsWith(' (2)')).toBe(true);
  });
  it('writes a workbook the real SheetJS accepts when two sheets share a name', async () => {
    const real = await vi.importActual<typeof Xlsx>('xlsx');
    const writeFile = vi.fn();
    vi.doMock('xlsx', () => ({ ...real, writeFile }));
    await exportExcel('twice.xlsx', [...sheets, ...sheets]);
    const wb = writeFile.mock.calls[0]?.[0] as { SheetNames: string[] };
    expect(wb.SheetNames).toEqual(['Summary', 'Summary (2)']);
    vi.doUnmock('xlsx');
  });
});
