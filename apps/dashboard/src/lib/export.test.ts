// @vitest-environment jsdom
import type * as Xlsx from 'xlsx';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportExcel, exportPdf, printHtml, sheetNames } from './export';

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
    expect(exportPdf('T', 'S', sheets, 'ltr')).toBe(true);
    listeners['load']?.();
    expect(win.print).toHaveBeenCalledTimes(1);
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    expect(exportPdf('T', 'S', sheets, 'ltr')).toBe(false);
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
