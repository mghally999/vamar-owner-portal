// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, type ApiCall } from '@/test/api';
import { building, buildingDetail, chequeRow, disputeDetail, disputeRow } from '@/test/fixtures';
import { at, renderApp, pickOption } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROWS = [
  { ...disputeRow(), chequeNos: ['000101', '000102'] },
  disputeRow({
    id: 'dsp-2',
    caseNo: 'RDC-2026-0533',
    type: 'eviction',
    status: 'hearing_scheduled',
    tenantName: null,
    amountClaimedFils: null,
    nextHearingDate: null,
  }),
].map((d) => ({ chequeNos: [], ...d }));

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/disputes': (c: ApiCall) =>
      c.query['status'] === 'closed' ? { items: [] } : { items: ROWS },
    'GET /api/staff/disputes/:id': disputeDetail(),
    'GET /api/staff/buildings': { items: [building()] },
    'GET /api/staff/buildings/bld-1': buildingDetail(),
    'GET /api/staff/cheques': {
      items: [
        chequeRow({ status: 'bounced' }),
        chequeRow({ id: 'chq-2', chequeNo: '000102', dueDate: '2027-01-05' }),
      ],
      nextCursor: null,
    },
    ...extra,
  };
}

describe('DisputesPage', () => {
  it('lists cases from the API and filters by status', async () => {
    const { api, user } = await renderApp('/disputes', { routes: routes() });
    const link = await screen.findByRole('link', { name: 'RDC-2026-0412' });
    expect(link.getAttribute('href')).toBe('/disputes/dsp-1');
    // One line at tablet width, not broken at each hyphen.
    expect(link.className.split(' ')).toContain('whitespace-nowrap');
    const row = link.closest('tr');
    if (!row) throw new Error('no row');
    expect(within(row).getByText('000101, 000102')).toBeTruthy();
    expect(within(row).getByText('Rent arrears')).toBeTruthy();
    expect(within(row).getByText('AED 47,500')).toBeTruthy();
    expect(within(row).getByText('12 Nov 2026')).toBeTruthy();
    expect(within(row).getByText('Open')).toBeTruthy();
    const second = screen.getByRole('link', { name: 'RDC-2026-0533' }).closest('tr');
    if (!second) throw new Error('no row');
    expect(within(second).getByText('Eviction')).toBeTruthy();
    expect(within(second).getByText('Hearing scheduled')).toBeTruthy();
    expect(within(second).getAllByText('—')).toHaveLength(4);
    // Between 768 and 1024 px cheque numbers and tenant make way so the status chip fits.
    expect(row.closest('table')?.className.split(' ')).toContain('lg:min-w-[800px]');
    for (const name of ['Cheque no.', 'Tenant']) {
      expect(screen.getByRole('columnheader', { name }).className).toContain('md:max-lg:hidden');
    }
    expect(screen.getByRole('columnheader', { name: 'Status' }).className).not.toContain('hidden');

    await user.hover(link);
    await vi.waitFor(() => {
      expect(api.to('GET', '/api/staff/disputes/dsp-1')).toHaveLength(1);
    });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'closed');
    expect(
      await screen.findByText(
        'No disputes. When a case is opened, record it here so the owner can follow it in the app.',
      ),
    ).toBeTruthy();
    expect(api.last('GET', '/api/staff/disputes').query).toEqual({
      status: 'closed',
      limit: '100',
    });

    await user.type(screen.getByRole('textbox', { name: 'Case or cheque number' }), '000102');
    await vi.waitFor(() => {
      expect(api.last('GET', '/api/staff/disputes').query).toEqual({
        status: 'closed',
        search: '000102',
        limit: '100',
      });
    });
  });

  it('loads more cases past the first page of 100', async () => {
    const { api, user } = await renderApp('/disputes', {
      routes: routes({
        'GET /api/staff/disputes': (c: ApiCall) =>
          c.query['cursor'] === 'cur-2'
            ? {
                items: [
                  { chequeNos: [], ...disputeRow({ id: 'dsp-101', caseNo: 'RDC-2026-0999' }) },
                ],
                nextCursor: null,
              }
            : { items: [ROWS[0]], nextCursor: 'cur-2' },
      }),
    });
    expect(await screen.findByText('RDC-2026-0412')).toBeTruthy();
    expect(screen.queryByText('RDC-2026-0999')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('RDC-2026-0999')).toBeTruthy();
    expect(api.last('GET', '/api/staff/disputes').query).toMatchObject({
      cursor: 'cur-2',
      limit: '100',
    });
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('opens a case for a unit with its current contract', async () => {
    const { api, user } = await renderApp('/disputes', {
      role: 'editor',
      routes: routes({ 'POST /api/staff/disputes': disputeDetail({ id: 'dsp-9' }) }),
    });
    await user.click(await screen.findByRole('button', { name: 'New dispute' }));
    const dialog = await screen.findByRole('dialog');
    const create = within(dialog).getByRole('button', { name: 'Create' });
    expect(create).toHaveProperty('disabled', true);

    await pickOption(user, within(dialog).getByLabelText(/^Building/), 'bld-1');
    const unitSelect = within(dialog).getByLabelText(/^Unit/);
    await within(unitSelect).findByRole('option', { name: '801 · Sara Khan' });
    await user.selectOptions(unitSelect, 'unit-801');
    await user.selectOptions(within(dialog).getByLabelText(/^Type/), 'bounced_cheque');
    expect(
      await within(dialog).findByText('A bounced-cheque case needs at least one cheque.'),
    ).toBeTruthy();
    expect(create).toHaveProperty('disabled', true);
    await user.type(within(dialog).getByRole('textbox', { name: 'Find by cheque number' }), '0001');
    await user.click(await within(dialog).findByRole('checkbox', { name: /000101/ }));
    expect(
      within(dialog).queryByText('A bounced-cheque case needs at least one cheque.'),
    ).toBeNull();
    await user.type(within(dialog).getByLabelText(/Amount claimed/), '47,500');
    await user.type(within(dialog).getByLabelText(/Next hearing/), '2026-12-03');
    await user.type(within(dialog).getByLabelText(/Internal notes/), ' Cheque 000101 bounced ');
    await user.click(create);

    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(api.last('POST', '/api/staff/disputes').body).toEqual({
      unitId: 'unit-801',
      contractId: 'con-1',
      tenantId: null,
      type: 'bounced_cheque',
      amountClaimedFils: 4_750_000,
      nextHearingDate: '2026-12-03',
      notes: 'Cheque 000101 bounced',
      chequeIds: ['chq-1'],
    });
  });

  it('sends nulls for a vacant unit without an amount or hearing', async () => {
    const { api, user } = await renderApp('/disputes', {
      routes: routes({
        'GET /api/staff/disputes': { items: [] },
        'POST /api/staff/disputes': disputeDetail({ id: 'dsp-9' }),
      }),
    });
    await screen.findByText(/^No disputes\./);
    const buttons = screen.getAllByRole('button', { name: 'New dispute' });
    await user.click(at(buttons, 1));
    const dialog = await screen.findByRole('dialog');
    await pickOption(user, within(dialog).getByLabelText(/^Building/), 'bld-1');
    const unitSelect = within(dialog).getByLabelText(/^Unit/);
    await within(unitSelect).findByRole('option', { name: '802' });
    await user.selectOptions(unitSelect, 'unit-802');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/disputes')).toHaveLength(1);
    });
    expect(api.last('POST', '/api/staff/disputes').body).toMatchObject({
      unitId: 'unit-802',
      contractId: null,
      amountClaimedFils: null,
      nextHearingDate: null,
      notes: '',
      chequeIds: [],
    });
  });

  it('shows Arabic labels, hides creation from viewers and shows the error state', async () => {
    await renderApp('/disputes', { lang: 'ar', role: 'viewer', routes: routes() });
    expect(await screen.findByText('متأخرات إيجار')).toBeTruthy();
    expect(screen.getByText('مفتوحة', { selector: 'span' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'قضية جديدة' })).toBeNull();
    expect(screen.queryAllByRole('button', { name: /dispute/i })).toHaveLength(0);
    cleanup();
    await renderApp('/disputes', {
      routes: routes({ 'GET /api/staff/disputes': apiError(500, 'internal') }),
    });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
