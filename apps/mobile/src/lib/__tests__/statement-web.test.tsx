/**
 * The web app's statement (statement.web.ts), as every iPhone owner gets it. A browser that can
 * draw the statement gets a PDF file (html-pdf.web.ts, stood in for here; its own tests are in
 * html-pdf-web.test.tsx). One that cannot gets it printed: Safari only lets a tap open a tab
 * before anything is awaited, so that tab is opened first and filled later; when drawing fails
 * after the wait, the statement is printed from a hidden frame in the page instead.
 */
import { jpegPagesToPdf } from '@vamar/shared/pdf';
import { shareStatementForPeriod, shareYearStatement } from '@/lib/statement-period';
import * as web from '@/lib/statement.web';
import { mockApi } from '@/test/api';
import { summary } from '@/test/fixtures';
import type { PlainDate } from '@vamar/shared';

// The statement modules read the web variant, as the web build does.
jest.mock('../statement', () => jest.requireActual<typeof web>('../statement.web'));

jest.mock('../html-pdf.web', () => ({
  canDrawPdf: jest.fn(() => false),
  embeddedFontSrc: jest.fn(() =>
    Promise.resolve("url(data:font/woff2;base64,AAAA) format('woff2')"),
  ),
  htmlToPdf: jest.fn(),
  savePdf: jest.fn(),
}));
const mockPdf = jest.requireMock<{
  canDrawPdf: jest.Mock<boolean, []>;
  embeddedFontSrc: jest.Mock<Promise<string>, []>;
  htmlToPdf: jest.Mock<Promise<Uint8Array>, [string]>;
  savePdf: jest.Mock<Promise<void>, [Uint8Array, string]>;
}>('../html-pdf.web');

/** A one-page PDF as html-pdf.web.ts makes it: a JPEG page (its first bytes are enough here). */
const onePagePdf = () =>
  jpegPagesToPdf([
    { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), widthPx: 1588, heightPx: 2244 },
  ]);

const g = globalThis as Record<string, unknown>;

function blankTab() {
  return {
    location: { href: '' },
    addEventListener: jest.fn((_event: string, onLoad: () => void) => {
      // The blob page loads once the address is set.
      queueMicrotask(onLoad);
    }),
    removeEventListener: jest.fn(),
    focus: jest.fn(),
    print: jest.fn(),
    close: jest.fn(),
  };
}

/** A tab whose address changes only once the new page has arrived, as in a browser. */
function slowTab() {
  const listeners: (() => void)[] = [];
  let current = 'about:blank';
  let pending = current;
  return {
    location: {
      get href() {
        return current;
      },
      set href(next: string) {
        pending = next;
      },
    },
    addEventListener: jest.fn((_event: string, onLoad: () => void) => {
      listeners.push(onLoad);
    }),
    removeEventListener: jest.fn(),
    focus: jest.fn(),
    print: jest.fn(),
    close: jest.fn(),
    /** The load event, before or after the statement arrived. */
    fireLoad(arrived: boolean) {
      if (arrived) current = pending;
      for (const l of listeners) l();
    },
  };
}

let tab: ReturnType<typeof blankTab>;
const open = () => (g.window as { open: jest.Mock }).open;

beforeEach(() => {
  mockPdf.canDrawPdf.mockReset().mockReturnValue(false);
  mockPdf.htmlToPdf.mockReset().mockImplementation(() => Promise.resolve(onePagePdf()));
  mockPdf.savePdf.mockReset().mockResolvedValue(undefined);
  mockPdf.embeddedFontSrc.mockClear();
  tab = blankTab();
  g.window = { open: jest.fn(() => tab) };
  jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:statement-1');
  jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  mockApi({
    'GET /api/owner/cheques': { body: { items: [], nextCursor: null } },
    'GET /api/owner/expenses': { body: { items: [], nextCursor: null } },
    'GET /api/owner/disputes': { body: { items: [], nextCursor: null } },
    'GET /api/owner/summary': { body: summary() },
  });
});

afterEach(() => {
  delete g.window;
});

const period = { from: '2026-10-01' as PlainDate, to: '2026-10-31' as PlainDate };

describe('the statement in the web app', () => {
  it('opens the tab during the tap, then shows the statement in it with the print dialog', async () => {
    const sharing = shareStatementForPeriod({
      ownerName: 'S',
      lang: 'en',
      period,
      query: { from: period.from, to: period.to },
      summary: summary(),
    });
    // Nothing awaited yet: the tab is already open.
    expect(open()).toHaveBeenCalledWith('', '_blank');
    await sharing;
    expect(open()).toHaveBeenCalledTimes(1);
    expect(tab.location.href).toBe('blob:statement-1');
    expect(tab.print).toHaveBeenCalledTimes(1);
    expect(tab.close).not.toHaveBeenCalled();
  });

  it('opens the yearly statement tab before the year summary is asked for', async () => {
    const sharing = shareYearStatement({ ownerName: 'S', lang: 'en', year: 2025 });
    expect(open()).toHaveBeenCalledTimes(1);
    await sharing;
    expect(open()).toHaveBeenCalledTimes(1);
    expect(tab.print).toHaveBeenCalledTimes(1);
  });

  it('closes the empty tab when the statement cannot be made', async () => {
    mockApi({ 'GET /api/owner/expenses': { status: 500, body: {} } });
    await expect(
      shareStatementForPeriod({
        ownerName: 'S',
        lang: 'en',
        period,
        query: { from: period.from, to: period.to },
        summary: summary(),
      }),
    ).rejects.toMatchObject({ status: 500 });
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(tab.print).not.toHaveBeenCalled();

    tab = blankTab();
    mockApi({ 'GET /api/owner/summary': { status: 500, body: {} } });
    await expect(shareYearStatement({ ownerName: 'S', lang: 'en', year: 2025 })).rejects.toThrow();
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it('prints from a frame in the page when the browser blocks the tab', async () => {
    // The frame is taken away a minute later; no real timer outlives the test.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    try {
      open().mockReturnValue(null);
      const page = fakePage();
      await web.shareStatement({
        ownerName: 'S',
        periodLabel: 'October 2026',
        cheques: [],
        lang: 'en',
        generatedOn: period.to,
      });
      expect(page.frame.win.print).toHaveBeenCalledTimes(1);
      expect(page.frame.srcdoc).toContain("url('/fonts/Almarai-Regular.woff2')");
    } finally {
      delete g.document;
      jest.useRealTimers();
    }
  });

  it('ignores a load of the blank page and prints once the statement is in the tab', async () => {
    const tab = slowTab();
    const printing = web.sharePeriodStatementHtml(() => '<p>x</p>', 'October 2026', tab as never);
    await Promise.resolve();
    tab.fireLoad(false);
    await Promise.resolve();
    expect(tab.print).not.toHaveBeenCalled();
    tab.fireLoad(true);
    await printing;
    expect(tab.print).toHaveBeenCalledTimes(1);
    expect(tab.location.href).toBe('blob:statement-1');
  });

  it('prints after a few seconds when the browser never says the tab loaded', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    try {
      const tab = slowTab();
      const printing = web.sharePeriodStatementHtml(() => '<p>x</p>', 'October 2026', tab as never);
      jest.advanceTimersByTime(web.STATEMENT_LOAD_TIMEOUT_MS - 1);
      await Promise.resolve();
      expect(tab.print).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      await printing;
      expect(tab.print).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

/** Just enough of a page for the hidden print frame: a body, and frames that load at once. */
function fakePage() {
  const listeners: Record<string, () => void> = {};
  const frame = {
    srcdoc: '',
    style: { cssText: '' },
    tabIndex: 0,
    onload: null as (() => void) | null,
    setAttribute: jest.fn(),
    remove: jest.fn(),
    win: {
      print: jest.fn(),
      focus: jest.fn(),
      addEventListener: jest.fn((event: string, fn: () => void) => {
        listeners[event] = fn;
      }),
    },
    get contentWindow() {
      return this.win;
    },
  };
  const body = {
    appendChild: jest.fn(() => {
      queueMicrotask(() => frame.onload?.());
    }),
  };
  g.document = { createElement: jest.fn(() => frame), body };
  return { frame, body, listeners };
}

describe('the statement as a PDF file in the web app', () => {
  beforeEach(() => {
    // A print frame is taken away a minute later; no real timer outlives a test.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
  });

  afterEach(() => {
    jest.useRealTimers();
    delete g.document;
  });

  const monthInput = {
    ownerName: 'سالم',
    periodLabel: 'أكتوبر 2026',
    cheques: [],
    lang: 'ar' as const,
    generatedOn: period.to,
  };

  it('opens no tab and shows no print dialog: the PDF file is saved', async () => {
    mockPdf.canDrawPdf.mockReturnValue(true);
    await shareStatementForPeriod({
      ownerName: 'S',
      lang: 'en',
      period,
      query: { from: period.from, to: period.to },
      summary: summary(),
    });
    expect(open()).not.toHaveBeenCalled();
    // Drawn from the same statement HTML, with the font inside it (an SVG image loads no file).
    const html = mockPdf.htmlToPdf.mock.calls[0]?.[0] ?? '';
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain("url(data:font/woff2;base64,AAAA) format('woff2')");
    const [bytes, name] = mockPdf.savePdf.mock.calls[0] ?? [];
    expect(new TextDecoder().decode(bytes?.subarray(0, 5))).toBe('%PDF-');
    expect(
      Buffer.from(bytes ?? [])
        .toString('latin1')
        .match(/\/Type \/Page /g),
    ).toHaveLength(1);
    expect(name).toMatch(/^vamar-statement-.+\.pdf$/);
    expect(tab.print).not.toHaveBeenCalled();
  });

  it('names the file after the period, as the phone does', async () => {
    mockPdf.canDrawPdf.mockReturnValue(true);
    expect(web.openStatementTab()).toBeNull();
    await web.shareStatement(monthInput, null);
    expect(mockPdf.savePdf.mock.calls[0]?.[1]).toBe('vamar-statement-أكتوبر-2026.pdf');
    expect(web.statementFileName('1 Oct – 31 Oct 2026')).toBe(
      'vamar-statement-1-Oct-31-Oct-2026.pdf',
    );
  });

  it('prints from a frame in the page when the canvas refuses its pixels (SecurityError)', async () => {
    mockPdf.canDrawPdf.mockReturnValue(true);
    mockPdf.htmlToPdf.mockRejectedValue(
      new DOMException('The canvas has been tainted by cross-origin data.', 'SecurityError'),
    );
    const page = fakePage();
    // No tab was opened during the tap (the PDF needed none), and none is opened now.
    await web.shareStatement(monthInput, web.openStatementTab());
    expect(open()).not.toHaveBeenCalled();
    expect(mockPdf.savePdf).not.toHaveBeenCalled();
    expect(page.body.appendChild).toHaveBeenCalledWith(page.frame);
    expect(page.frame.srcdoc).toContain('dir="rtl"');
    expect(page.frame.srcdoc).toContain("url('/fonts/Almarai-Regular.woff2')");
    expect(page.frame.win.print).toHaveBeenCalledTimes(1);
  });

  it('takes the print frame away once printing is over, or after a minute', async () => {
    mockPdf.canDrawPdf.mockReturnValue(true);
    mockPdf.htmlToPdf.mockRejectedValue(new Error('no font'));
    let page = fakePage();
    await web.shareStatement(monthInput, null);
    expect(page.frame.remove).not.toHaveBeenCalled();
    page.listeners.afterprint?.();
    jest.advanceTimersByTime(1000);
    expect(page.frame.remove).toHaveBeenCalledTimes(1);

    page = fakePage();
    await web.shareStatement(monthInput, null);
    jest.advanceTimersByTime(web.PRINT_FRAME_LIFETIME_MS);
    expect(page.frame.remove).toHaveBeenCalledTimes(1);
  });

  it('uses a tab opened during the tap when the browser cannot draw the PDF', async () => {
    mockPdf.canDrawPdf.mockReturnValue(false);
    expect(web.openStatementTab()).toBe(tab);
    await web.shareStatement(monthInput, tab as never);
    expect(mockPdf.htmlToPdf).not.toHaveBeenCalled();
    expect(tab.print).toHaveBeenCalledTimes(1);
  });
});
