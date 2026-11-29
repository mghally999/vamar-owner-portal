/**
 * The web app's statement (statement.web.ts), as every iPhone owner gets it: Safari only lets a
 * tap open a tab before anything is awaited, so the tab is opened first and filled later.
 */
import { shareStatementForPeriod, shareYearStatement } from '@/lib/statement-period';
import * as web from '@/lib/statement.web';
import { mockApi } from '@/test/api';
import { summary } from '@/test/fixtures';
import type { PlainDate } from '@vamar/shared';

// The statement modules read the web variant, as the web build does.
jest.mock('../statement', () => jest.requireActual<typeof web>('../statement.web'));

const g = globalThis as Record<string, unknown>;

function blankTab() {
  return {
    location: { href: '' },
    addEventListener: jest.fn((_event: string, onLoad: () => void) => {
      // The blob page loads once the address is set.
      queueMicrotask(onLoad);
    }),
    focus: jest.fn(),
    print: jest.fn(),
    close: jest.fn(),
  };
}

let tab: ReturnType<typeof blankTab>;
const open = () => (g.window as { open: jest.Mock }).open;

beforeEach(() => {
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

  it('says the browser refused when it blocks the tab', async () => {
    open().mockReturnValue(null);
    await expect(
      web.shareStatement({
        ownerName: 'S',
        periodLabel: 'October 2026',
        cheques: [],
        lang: 'en',
        generatedOn: period.to,
      }),
    ).rejects.toThrow('popup blocked');
  });
});
