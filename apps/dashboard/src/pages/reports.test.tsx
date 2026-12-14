// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Xlsx from 'xlsx';
import { apiError, type ApiCall } from '@/test/api';
import { building, chequeRow, owner, ownerDetail, page } from '@/test/fixtures';
import { bucket, reportSummary, settings, v2Routes } from '@/test/fixtures-v2';
import { renderApp, pickOption } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

// The browser resolves presets such as "last 3 months" from today: the fixtures are for
// mid-November 2026 in Dubai, so the clock is pinned there (timers stay real).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-15T08:00:00+04:00'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const routes = (extra: Record<string, unknown> = {}) =>
  v2Routes({
    'GET /api/staff/buildings': { items: [building()] },
    'GET /api/staff/owners': page([owner()]),
    'GET /api/staff/reports/summary': reportSummary(),
    'GET /api/staff/cheques': page([chequeRow({ status: 'bounced' })]),
    ...extra,
  });

describe('ReportsPage', () => {
  it('shows the building P&L by month, switches reports, and filters by building', async () => {
    const { api, user } = await renderApp('/reports?preset=last_3_months', { routes: routes() });
    expect(await screen.findByRole('heading', { name: /Building P&L/ })).toBeTruthy();
    expect(
      screen.getByRole('rowheader', { name: 'October 2026' }) || screen.getByText('October 2026'),
    ).toBeTruthy();
    expect(screen.getAllByText('AED 22,000').length).toBeGreaterThan(0); // monthly net
    expect(screen.getByText('44,000')).toBeTruthy(); // net card
    expect(api.last('GET', '/api/staff/reports/summary').query).toEqual({
      preset: 'last_3_months',
    });

    await pickOption(user, screen.getByRole('combobox', { name: 'Building' }), 'bld-1');
    await vi.waitFor(() => {
      expect(api.last('GET', '/api/staff/reports/summary').query['buildingId']).toBe('bld-1');
    });
    await user.click(screen.getByRole('tab', { name: 'Expenses by category' }));
    expect(await screen.findByText('Building staff salaries')).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Rent collection rate' }));
    // The total and each month show their collection rate.
    expect((await screen.findAllByText('75%')).length).toBeGreaterThan(1);
    await user.click(screen.getByRole('tab', { name: 'Occupancy over time' }));
    expect(await screen.findByText(/30 \/ 40/)).toBeTruthy();
    // The chart counts units: its own title, and values read as units, never as dirhams.
    const chart = screen.getByRole('img', { name: 'Occupancy over time' });
    const tips = [...chart.querySelectorAll('title')].map((n) => n.textContent ?? '');
    expect(tips.length).toBeGreaterThan(0);
    expect(tips.every((x) => /: \d+ units$/.test(x))).toBe(true);
    expect(tips.some((x) => x.includes('AED'))).toBe(false);
    await user.click(screen.getByRole('tab', { name: 'Outstanding and bounced' }));
    expect(await screen.findByText('Sara Khan')).toBeTruthy();
    expect(api.last('GET', '/api/staff/cheques').query).toMatchObject({
      from: '2026-09-01',
      status: 'upcoming,deposited,bounced',
    });
  });

  it('the owner statement asks for an owner first, then sends the owner id', async () => {
    const { api, user } = await renderApp('/reports', { routes: routes() });
    await screen.findByRole('heading', { name: /Building P&L/ });
    await user.click(screen.getByRole('tab', { name: 'Owner statement' }));
    expect(await screen.findByText('Choose an owner to see their statement.')).toBeTruthy();
    // Nothing to export before an owner is chosen (the cached portfolio figures are not theirs).
    const excel = screen.getByRole('button', { name: 'Export to Excel' }) as HTMLButtonElement;
    const pdf = screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement;
    expect(excel.disabled).toBe(true);
    expect(pdf.disabled).toBe(true);
    const picker = screen.getByRole('combobox', { name: 'Owner' });
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: /Ahmed Al Mansouri/ }));
    await vi.waitFor(() => {
      expect(api.last('GET', '/api/staff/reports/summary').query['ownerId']).toBe('own-1');
    });
    expect(
      await screen.findByRole('heading', { name: /Owner statement · Ahmed Al Mansouri/ }),
    ).toBeTruthy();
    expect(excel.disabled).toBe(false);
    expect(pdf.disabled).toBe(false);
  });

  it('keeps the report, building and owner in the URL and names the owner after a reload', async () => {
    const { api, router } = await renderApp(
      '/reports?report=ownerStatement&ownerId=own-2&buildingId=bld-1',
      {
        routes: routes({
          'GET /api/staff/owners/own-2': ownerDetail({ id: 'own-2', nameEn: 'Fatima Al Zarooni' }),
        }),
      },
    );
    expect(
      await screen.findByRole('heading', { name: /Owner statement · Fatima Al Zarooni/ }),
    ).toBeTruthy();
    expect(api.last('GET', '/api/staff/reports/summary').query).toMatchObject({
      ownerId: 'own-2',
      buildingId: 'bld-1',
    });
    // The outstanding cheques are only asked for on their own tab.
    expect(api.to('GET', '/api/staff/cheques')).toEqual([]);
    expect(router.state.location.search).toMatchObject({ report: 'ownerStatement' });
  });

  it('exports to Excel and downloads a PDF file without the print dialog', async () => {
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
    const renderReportPdf = vi.fn(async () =>
      Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46])),
    );
    vi.doMock('@/lib/pdf-render', () => ({ renderReportPdf }));
    const open = vi.spyOn(window, 'open');
    const saved: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      if (this.download) saved.push(this);
    });
    // Only the blob helpers are stubbed: the router still needs the real URL class.
    const urlStatics = URL as unknown as Record<string, unknown>;
    urlStatics['createObjectURL'] = vi.fn(() => 'blob:r');
    urlStatics['revokeObjectURL'] = vi.fn();
    const { user } = await renderApp('/reports?preset=last_3_months', { routes: routes() });
    await screen.findByRole('heading', { name: /Building P&L/ });
    await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
    await vi.waitFor(() => {
      expect(writeFile).toHaveBeenCalledWith(
        { sheets: ['Building P&L', 'Expenses by category'] },
        'vamar-buildingPnl-2026-09-01-2026-10-31.xlsx',
      );
    });
    const pdf = screen.getByRole('button', { name: 'Download PDF' });
    expect(pdf.getAttribute('title')).toBe('Downloads the report as a PDF file.');
    await user.click(pdf);
    await vi.waitFor(() => {
      expect(saved.map((a) => a.download)).toEqual(['vamar-buildingPnl-2026-09-01-2026-10-31.pdf']);
    });
    expect(renderReportPdf).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('<h1>Building P&amp;L</h1>'),
      'ltr',
    );
    expect(open).not.toHaveBeenCalled();
    vi.doUnmock('xlsx');
    vi.doUnmock('@/lib/pdf-render');
  });

  it('opens the print view when the browser cannot draw the PDF, in Arabic', async () => {
    vi.doMock('@/lib/pdf-render', () => ({
      renderReportPdf: () => Promise.reject(new DOMException('Tainted', 'SecurityError')),
    }));
    const listeners: Record<string, () => void> = {};
    const win = {
      addEventListener: vi.fn((n: string, fn: () => void) => {
        listeners[n] = fn;
      }),
      focus: vi.fn(),
      print: vi.fn(),
    };
    const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
    const urlStatics = URL as unknown as Record<string, unknown>;
    urlStatics['createObjectURL'] = vi.fn(() => 'blob:r');
    urlStatics['revokeObjectURL'] = vi.fn();
    const { user } = await renderApp('/reports', { lang: 'ar', routes: routes() });
    await screen.findByRole('heading', { name: /أرباح وخسائر المبنى|المبنى/ });
    await user.click(screen.getByRole('button', { name: 'تنزيل PDF' }));
    expect(
      await screen.findByText(
        'تعذّر على هذا المتصفح إنشاء ملف PDF، لذا فُتح عرض الطباعة: اختر "حفظ بصيغة PDF" هناك.',
      ),
    ).toBeTruthy();
    expect(open).toHaveBeenCalledTimes(1);
    listeners['load']?.();
    expect(win.print).toHaveBeenCalledTimes(1);
    vi.doUnmock('@/lib/pdf-render');
  });

  it.each(['en', 'ar'] as const)(
    'every report exports a workbook with sheet names Excel accepts (%s)',
    async (lang) => {
      // The real SheetJS refuses a repeated or invalid sheet name; only the download is faked.
      const real = await vi.importActual<typeof Xlsx>('xlsx');
      const writeFile = vi.fn();
      vi.doMock('xlsx', () => ({ ...real, writeFile }));
      const { user } = await renderApp('/reports?preset=last_3_months&ownerId=own-1', {
        lang,
        routes: routes({ 'GET /api/staff/owners/own-1': ownerDetail() }),
      });
      const excel = lang === 'ar' ? 'تصدير إلى Excel' : 'Export to Excel';
      const tabs = await screen.findAllByRole('tab');
      expect(tabs).toHaveLength(6);
      for (const [i, tab] of tabs.entries()) {
        await user.click(tab);
        await vi.waitFor(() => {
          expect((screen.getByRole('button', { name: excel }) as HTMLButtonElement).disabled).toBe(
            false,
          );
        });
        await user.click(screen.getByRole('button', { name: excel }));
        await vi.waitFor(() => {
          expect(writeFile).toHaveBeenCalledTimes(i + 1);
        });
        const wb = writeFile.mock.calls[i]?.[0] as { SheetNames: string[] };
        expect(wb.SheetNames).toHaveLength(2);
        expect(new Set(wb.SheetNames.map((n) => n.toLowerCase())).size).toBe(2);
        for (const n of wb.SheetNames) expect(n.length).toBeLessThanOrEqual(31);
      }
      vi.doUnmock('xlsx');
    },
  );

  it('shows the error state and a blocked popup', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const { user } = await renderApp('/reports', {
      routes: routes({
        'GET /api/staff/reports/summary': (c: ApiCall) =>
          c.query['buildingId']
            ? apiError(500, 'internal')
            : reportSummary({
                comparison: { from: '2026-07-01', to: '2026-08-31' },
                previous: {
                  rent: reportSummary().rent,
                  expenses: reportSummary().expenses,
                  netFils: 1,
                },
              }),
      }),
    });
    await screen.findByRole('heading', { name: /Building P&L/ });
    await user.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    await pickOption(user, screen.getByRole('combobox', { name: 'Building' }), 'bld-1');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(within(document.body).queryByText('Choose an owner to see their statement.')).toBeNull();
  });

  it('retries, then shows a single month with nothing booked, empty units, and pages and exports the outstanding cheques', async () => {
    const writeFile = vi.fn();
    const sheets: unknown[][][] = [];
    vi.doMock('xlsx', () => ({
      utils: {
        book_new: () => ({}),
        aoa_to_sheet: (rows: unknown[][]) => {
          sheets.push(rows);
          return rows;
        },
        book_append_sheet: vi.fn(),
      },
      writeFile,
    }));
    let summaryCalls = 0;
    const { api, user } = await renderApp('/reports?preset=this_month', {
      routes: routes({
        'GET /api/staff/settings': settings({ showBeforeFeeLabel: false }),
        'GET /api/staff/reports/summary': () => {
          summaryCalls += 1;
          if (summaryCalls === 1) return apiError(500, 'internal');
          return reportSummary({
            buckets: [bucket('2026-11', { occupiedUnits: 0, totalUnits: 0 })],
            byCategory: [],
          });
        },
        'GET /api/staff/cheques': (c: ApiCall) =>
          c.query['cursor']
            ? page([chequeRow({ id: 'chq-p2', tenantName: 'Second Page' })])
            : page(
                [
                  chequeRow({
                    id: 'chq-blank',
                    chequeNo: null,
                    amountFils: null,
                    tenantName: 'No Amount Yet',
                  }),
                ],
                'cur-2',
              ),
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: /Building P&L/ })).toBeTruthy();
    // The fee label is turned off in settings; a single month draws no chart.
    expect(screen.queryByText("Before Vamar's management fee")).toBeNull();
    expect(screen.queryByText('Rent and expenses by month')).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Expenses by category' }));
    expect(await screen.findByText('Nothing in this period.')).toBeTruthy();
    // A month with no units shows 0% occupied instead of dividing by zero.
    await user.click(screen.getByRole('tab', { name: 'Occupancy over time' }));
    expect((await screen.findAllByText('0%')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('tab', { name: 'Outstanding and bounced' }));
    const row = (await screen.findByText('No Amount Yet')).closest('tr');
    expect(row && within(row).getAllByText('—').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Second Page')).toBeTruthy();
    expect(api.last('GET', '/api/staff/cheques').query['cursor']).toBe('cur-2');

    await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
    await vi.waitFor(() => {
      expect(writeFile).toHaveBeenCalledTimes(1);
    });
    // A cheque without a number or amount is exported as blanks, not as zero.
    const blank = sheets[0]?.find((r) => r[3] === 'No Amount Yet');
    expect(blank?.[4]).toBe('');
    expect(blank?.[5]).toBeNull();
    vi.doUnmock('xlsx');
  });

  it('exports every outstanding cheque, also the pages not loaded on screen', async () => {
    const writeFile = vi.fn();
    const sheets: unknown[][][] = [];
    vi.doMock('xlsx', () => ({
      utils: {
        book_new: () => ({}),
        aoa_to_sheet: (rows: unknown[][]) => {
          sheets.push(rows);
          return rows;
        },
        book_append_sheet: vi.fn(),
      },
      writeFile,
    }));
    const { user } = await renderApp('/reports?preset=this_month', {
      routes: routes({
        'GET /api/staff/cheques': (c: ApiCall) =>
          c.query['cursor'] === 'cur-3'
            ? page([chequeRow({ id: 'chq-p3', tenantName: 'Third Page' })])
            : c.query['cursor'] === 'cur-2'
              ? page([chequeRow({ id: 'chq-p2', tenantName: 'Second Page' })], 'cur-3')
              : page([chequeRow({ id: 'chq-p1', tenantName: 'First Page' })], 'cur-2'),
      }),
    });
    await user.click(await screen.findByRole('tab', { name: 'Outstanding and bounced' }));
    expect(await screen.findByText('First Page')).toBeTruthy();
    expect(screen.queryByText('Second Page')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
    await vi.waitFor(() => {
      expect(writeFile).toHaveBeenCalledTimes(1);
    });
    const tenants = (sheets[0] ?? []).map((r) => r[3]);
    expect(tenants).toEqual(expect.arrayContaining(['First Page', 'Second Page', 'Third Page']));
    vi.doUnmock('xlsx');
  });
});
