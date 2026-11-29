// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, stubNewTab, type ApiCall } from '@/test/api';
import { chequeRow, disputeDetail } from '@/test/fixtures';
import { renderApp } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:claim');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CHEQUES = [
  {
    id: 'chq-1',
    chequeNo: '000101',
    bankName: 'Emirates NBD',
    amountFils: 2_375_000,
    dueDate: '2026-07-01',
    status: 'bounced',
    bouncedAt: '2026-07-03T06:00:00.000Z',
    bounceReason: 'Insufficient funds',
    contractId: 'con-1',
  },
];

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/disputes/dsp-1': { ...disputeDetail(), cheques: CHEQUES },
    'PUT /api/staff/disputes/dsp-1/cheques': (c: ApiCall) => ({
      items: CHEQUES.filter((q) => (c.body as { chequeIds: string[] }).chequeIds.includes(q.id)),
    }),
    'GET /api/staff/cheques': {
      items: [chequeRow({ status: 'bounced' }), chequeRow({ id: 'chq-2', chequeNo: '000102' })],
      nextCursor: null,
    },
    'GET /api/staff/expenses': {
      items: [
        {
          id: 'exp-1',
          reasonAr: 'رسوم المحكمة',
          reasonEn: 'Court fees',
          invoiceNo: 'NL-2026-7',
          invoiceDate: '2026-09-20',
          totalFils: 450_000,
          vatFils: 0,
          status: 'posted',
          kind: 'variable',
          vendorName: 'Nasser Legal',
          categoryNameAr: 'قانوني',
          categoryNameEn: 'Legal and court fees',
          allocationMethod: 'single_unit',
        },
      ],
      nextCursor: null,
      totals: {},
    },
    'GET /api/staff/holidays': {
      items: [
        { date: '2026-12-02', nameAr: 'اليوم الوطني', nameEn: 'National Day', tentative: false },
      ],
    },
    'PATCH /api/staff/disputes/dsp-1': { ok: true },
    'POST /api/staff/disputes/dsp-1/updates': { ok: true },
    'POST /api/staff/attachments': { id: 'att-2' },
    'DELETE /api/staff/attachments/:id': { ok: true },
    'GET /api/staff/attachments/att-1': () =>
      new Response(new Blob(['%PDF'], { type: 'application/pdf' })),
    ...extra,
  };
}

describe('DisputeDetailPage', () => {
  it('shows the case, its updates and attachments', async () => {
    await renderApp('/disputes/dsp-1', { routes: routes() });
    // The first render also loads the date-picker chunk: the suite's 30 s wait covers a busy machine.
    expect(await screen.findByRole('heading', { name: 'Case RDC-2026-0412' })).toBeTruthy();
    expect(screen.getByText('Rent arrears')).toBeTruthy();
    expect(screen.getByText('Al Noor Tower · 801')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Contract' }).getAttribute('href')).toBe(
      '/contracts/con-1',
    );
    expect(screen.getByText('AED 47,500')).toBeTruthy();
    expect(screen.getByText('Case filed at the Rental Dispute Centre.')).toBeTruthy();
    expect(screen.getByText('Owner sees this')).toBeTruthy();
    expect(screen.getByText('Internal')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'claim.pdf' })).toBeTruthy();
    expect(screen.getByText('200 KB')).toBeTruthy();
    // The cheques the case is about, and the legal fees recorded against it.
    expect(screen.getByRole('link', { name: 'Open cheque 000101' }).getAttribute('href')).toBe(
      '/cheques/chq-1',
    );
    expect(screen.getByText('Insufficient funds')).toBeTruthy();
    expect(screen.getByText('Emirates NBD')).toBeTruthy();
    expect((await screen.findByRole('link', { name: 'Court fees' })).getAttribute('href')).toBe(
      '/expenses/exp-1',
    );
    expect(screen.getByText('AED 4,500')).toBeTruthy();
    // The expense status in words, never the stored code.
    const fee = screen.getByRole('link', { name: 'Court fees' }).parentElement;
    expect(fee?.textContent).toContain('Posted');
    expect(fee?.textContent).not.toContain('posted');
  });

  it('links the cheques of the case as a set and never leaves a bounced-cheque case empty', async () => {
    const { api, user } = await renderApp('/disputes/dsp-1', {
      role: 'editor',
      routes: routes({
        'GET /api/staff/disputes/dsp-1': {
          ...disputeDetail({ type: 'bounced_cheque' }),
          cheques: CHEQUES,
        },
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Link cheques' }));
    const dialog = await screen.findByRole('dialog');
    const first = await within(dialog).findByRole('checkbox', { name: /000101/ });
    expect(first).toHaveProperty('checked', true);
    await user.click(first);
    expect(
      within(dialog).getByText('A bounced-cheque case needs at least one cheque.'),
    ).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    await user.click(within(dialog).getByRole('checkbox', { name: /000102/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => {
      expect(api.last('PUT', '/api/staff/disputes/dsp-1/cheques').body).toEqual({
        chequeIds: ['chq-2'],
      });
    });
    expect(await screen.findByText('Cheques linked.')).toBeTruthy();
  });

  it('changes the hearing date and the status', async () => {
    const { api, user } = await renderApp('/disputes/dsp-1', { role: 'editor', routes: routes() });
    const hearing = await screen.findByDisplayValue('12/11/2026');
    fireEvent.change(hearing, { target: { value: '02/12/2026' } });
    fireEvent.blur(hearing);
    expect(await screen.findByText(/public holiday/)).toBeTruthy();
    fireEvent.change(hearing, { target: { value: '01/12/2026' } });
    fireEvent.blur(hearing);
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/disputes/dsp-1').body).toEqual({
        nextHearingDate: '2026-12-01',
      });
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.change(hearing, { target: { value: '' } });
    fireEvent.blur(hearing);
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/disputes/dsp-1').body).toEqual({
        nextHearingDate: null,
      });
    });
    expect(confirm).toHaveBeenCalledWith('Remove the next hearing date from this case?');
    confirm.mockRestore();

    await user.selectOptions(screen.getByDisplayValue('Open'), 'closed');
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/disputes/dsp-1').body).toEqual({ status: 'closed' });
    });
  });

  it('asks before the clear button removes the hearing date', async () => {
    const { api, user } = await renderApp('/disputes/dsp-1', {
      role: 'editor',
      lang: 'ar',
      routes: routes(),
    });
    await screen.findByDisplayValue('12/11/2026');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await user.click(screen.getByRole('button', { name: 'مسح التاريخ' }));
    expect(confirm).toHaveBeenCalledWith('هل تريد حذف موعد الجلسة القادمة من هذه القضية؟');
    // Kept: nothing was sent and the date is still shown.
    expect(api.to('PATCH', '/api/staff/disputes/dsp-1')).toEqual([]);
    expect(screen.getByDisplayValue('12/11/2026')).toBeTruthy();
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'مسح التاريخ' }));
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/disputes/dsp-1').body).toEqual({
        nextHearingDate: null,
      });
    });
    confirm.mockRestore();
  });

  it('adds an internal update', async () => {
    const { api, user } = await renderApp('/disputes/dsp-1', { routes: routes() });
    const note = await screen.findByRole('textbox', { name: 'Add update' });
    const add = screen.getByRole('button', { name: 'Add update' });
    expect(add).toHaveProperty('disabled', true);
    await user.type(note, 'Hearing moved by the court. ');
    await user.click(screen.getByRole('checkbox', { name: 'Visible to the owner in the app' }));
    await user.click(add);
    expect(await screen.findByText('Update added.')).toBeTruthy();
    expect(api.last('POST', '/api/staff/disputes/dsp-1/updates').body).toEqual({
      note: 'Hearing moved by the court.',
      visibleToOwner: false,
    });
    expect(note).toHaveProperty('value', '');
  });

  it('opens, uploads and removes attachments', async () => {
    const { tab, open } = stubNewTab();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { api, user, container } = await renderApp('/disputes/dsp-1', { routes: routes() });
    await user.click(await screen.findByRole('button', { name: 'claim.pdf' }));
    // The tab opens during the click (no pop-up block), then shows the file once it arrived.
    expect(open).toHaveBeenCalledWith('', '_blank');
    await vi.waitFor(() => {
      expect(tab.location.href).toBe('blob:claim');
    });
    expect(tab.opener).toBeNull();
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0] as File;
    expect(blob.name).toBe('claim.pdf');
    expect(blob.type).toBe('application/pdf');
    expect(api.last('GET', '/api/staff/attachments/att-1').headers.get('authorization')).toBe(
      'Bearer access-1',
    );

    const input = container.ownerDocument.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('no file input');
    await user.upload(input, new File(['%PDF'], 'judgment.pdf', { type: 'application/pdf' }));
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/attachments')).toHaveLength(1);
    });
    const form = api.last('POST', '/api/staff/attachments').body as FormData;
    expect(form.get('entityType')).toBe('dispute');
    expect(form.get('entityId')).toBe('dsp-1');
    expect((form.get('file') as File).name).toBe('judgment.pdf');

    // The remove button sits next to the file name.
    const row = screen.getByRole('button', { name: 'claim.pdf' }).parentElement;
    if (!row) throw new Error('no attachment row');
    // Deleting asks first; a "no" keeps the file.
    confirm.mockReturnValueOnce(false);
    await user.click(within(row).getByRole('button', { name: 'Delete file claim.pdf' }));
    expect(api.to('DELETE', '/api/staff/attachments/att-1')).toHaveLength(0);
    await user.click(within(row).getByRole('button', { name: 'Delete file claim.pdf' }));
    expect(confirm).toHaveBeenLastCalledWith('Delete the file claim.pdf? This cannot be undone.');
    await vi.waitFor(() => {
      expect(api.to('DELETE', '/api/staff/attachments/att-1')).toHaveLength(1);
    });
  });

  it('saves edited internal notes', async () => {
    const { api, user } = await renderApp('/disputes/dsp-1', { routes: routes() });
    const notes = await screen.findByRole('textbox', {
      name: 'Internal notes (never shown to owners)',
    });
    expect(notes).toHaveProperty('value', 'Tenant asked for a payment plan.');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', true);
    await user.type(notes, ' Declined.');
    await user.click(save);
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/disputes/dsp-1').body).toEqual({
        notes: 'Tenant asked for a payment plan. Declined.',
      });
    });
  });

  it('is read-only for a viewer', async () => {
    await renderApp('/disputes/dsp-1', {
      role: 'viewer',
      routes: routes({
        'GET /api/staff/disputes/dsp-1': disputeDetail({
          notes: '',
          updates: [],
          attachments: [],
          tenant: null,
          contractId: null,
        }),
      }),
    });
    expect(await screen.findByText('12 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Open', { selector: 'p' })).toBeTruthy();
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
    expect(screen.getByText('No files attached.')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Contract' })).toBeNull();
  });

  it('shows the error state', async () => {
    await renderApp('/disputes/dsp-1', {
      routes: { 'GET /api/staff/disputes/dsp-1': apiError(500, 'internal') },
    });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
