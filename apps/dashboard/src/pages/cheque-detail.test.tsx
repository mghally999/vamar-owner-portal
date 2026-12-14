// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/test/api';
import { chequeDetail } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import type { ChequeDetail } from '@/lib/types';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:cheque-image');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

const STATUS_OK = { cheque: { status: 'deposited', contractId: 'con-1' }, replacement: null };

function routesFor(c: ChequeDetail, extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/cheques/chq-1': c,
    'POST /api/staff/cheques/chq-1/status': STATUS_OK,
    ...extra,
  };
}

async function openStatusDialog(user: Awaited<ReturnType<typeof renderApp>>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Change status' }));
  return screen.findByRole('dialog');
}

describe('ChequeDetailPage', () => {
  it('shows the cheque, its timeline and its links', async () => {
    await renderApp('/cheques/chq-1', {
      routes: routesFor(
        chequeDetail({
          status: 'bounced',
          bounceReason: 'Insufficient funds',
          replacesChequeId: 'chq-0',
          replacedBy: {
            id: 'chq-9',
            chequeNo: '000909',
            dueDate: '2026-11-01',
            amountFils: 2_375_000,
            status: 'upcoming',
          },
        }),
      ),
    });
    expect(await screen.findByRole('heading', { name: 'Cheque no. 000101' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Al Noor Tower · 801' }).getAttribute('href')).toBe(
      '/contracts/con-1',
    );
    expect(screen.getByText('AED 23,750')).toBeTruthy();
    expect(screen.getByText('Insufficient funds')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Replaced by cheque 000909' }).getAttribute('href'),
    ).toBe('/cheques/chq-9');
    expect(screen.getByRole('link', { name: /Replaces cheque/ }).getAttribute('href')).toBe(
      '/cheques/chq-0',
    );
    expect(screen.getByText('Created with the contract')).toBeTruthy();
    expect(screen.getByText('No image attached.')).toBeTruthy();
  });

  it('words the bank date and an admin correction of a step in Arabic', async () => {
    await renderApp('/cheques/chq-1', {
      lang: 'ar',
      routes: routesFor(
        chequeDetail({
          status: 'deposited',
          timeline: [
            {
              id: 'ev-2',
              fromStatus: 'cleared',
              toStatus: 'deposited',
              note: 'Called the tenant | Admin correction: Wrong cheque | Bank date 2026-11-10',
              at: '2026-11-11T06:00:00.000Z',
              actorName: 'Mariam Haddad',
            },
          ],
        }),
      ),
    });
    expect(await screen.findByText('Called the tenant')).toBeTruthy();
    expect(screen.getByText('تصحيح من المدير: Wrong cheque')).toBeTruthy();
    expect(screen.getByText('تاريخ البنك: 10 نوفمبر 2026')).toBeTruthy();
    expect(screen.queryByText(/Bank date|Admin correction|2026-11-10/)).toBeNull();
  });

  it('shows the lease contract the cheque belongs to', async () => {
    await renderApp('/cheques/chq-1', {
      routes: routesFor(
        chequeDetail({
          tenantName: 'Bright Trading LLC',
          contractStartDate: '2026-03-15',
          contractEndDate: '2027-03-14',
        }),
      ),
    });
    const card = (await screen.findByRole('heading', { name: 'Lease contract' })).parentElement
      ?.nextElementSibling as HTMLElement;
    expect(within(card).getByText('Bright Trading LLC')).toBeTruthy();
    expect(within(card).getByText('Start date')).toBeTruthy();
    expect(within(card).getByText('15 Mar 2026')).toBeTruthy();
    expect(within(card).getByText('End date')).toBeTruthy();
    expect(within(card).getByText('14 Mar 2027')).toBeTruthy();
    expect(within(card).getByText('Active')).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Open the contract' }).getAttribute('href')).toBe(
      '/contracts/con-1',
    );
  });

  it('shows the lease dates in Arabic, each kept whole', async () => {
    await renderApp('/cheques/chq-1', { lang: 'ar', routes: routesFor(chequeDetail()) });
    expect(await screen.findByRole('heading', { name: 'عقد الإيجار' })).toBeTruthy();
    expect(screen.getByText('1 يناير 2026').closest('bdi')).toBeTruthy();
    expect(screen.getByText('31 ديسمبر 2026').closest('bdi')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'فتح العقد' })).toBeTruthy();
  });

  it('shows a stored photo at once, fetched with the access token, with open and download', async () => {
    const { api } = await renderApp('/cheques/chq-1', {
      routes: routesFor(chequeDetail({ hasImage: true, imageKey: 'cheque/chq-1/a.png' }), {
        'GET /api/staff/cheques/chq-1/image': () =>
          new Response(PNG, { headers: { 'content-type': 'image/png' } }),
      }),
    });
    const img = await screen.findByRole('img', { name: 'Cheque image' });
    expect(img.getAttribute('src')).toBe('blob:cheque-image');
    expect(api.last('GET', '/api/staff/cheques/chq-1/image').headers.get('authorization')).toBe(
      'Bearer access-1',
    );
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(
      'blob:cheque-image',
    );
    const download = screen.getByRole('link', { name: 'Download' });
    expect(download.getAttribute('href')).toBe('blob:cheque-image');
    expect(download.getAttribute('download')).toBe('cheque-000101.png');
    expect(screen.queryByText('PDF file')).toBeNull();
  });

  it('offers a stored PDF to open and download instead of a picture', async () => {
    // A PDF sent without its type is still known by its first bytes.
    await renderApp('/cheques/chq-1', {
      routes: routesFor(chequeDetail({ hasImage: true, imageKey: 'cheque/chq-1/a.pdf' }), {
        'GET /api/staff/cheques/chq-1/image': () =>
          new Response('%PDF-1.4 scan', {
            headers: { 'content-type': 'application/octet-stream' },
          }),
      }),
    });
    expect(await screen.findByText('PDF file')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Cheque image' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open PDF' }).getAttribute('target')).toBe('_blank');
    const download = screen.getByRole('link', { name: 'Download' });
    expect(download.getAttribute('download')).toBe('cheque-000101.pdf');
    expect(screen.getByText('cheque-000101.pdf')).toBeTruthy();
  });

  it('renews the session once when the token has expired, and offers a retry when the file fails', async () => {
    let calls = 0;
    const { api, user } = await renderApp('/cheques/chq-1', {
      routes: routesFor(chequeDetail({ hasImage: true }), {
        'GET /api/staff/cheques/chq-1/image': () => {
          calls += 1;
          if (calls === 1) return new Response('{}', { status: 401 });
          if (calls === 2) return new Response('{}', { status: 500 });
          return new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } });
        },
      }),
    });
    expect(await screen.findByText('The file could not be loaded.')).toBeTruthy();
    expect(api.to('GET', '/api/staff/cheques/chq-1/image')).toHaveLength(2);
    expect(api.to('POST', '/api/auth/staff/refresh').length).toBeGreaterThanOrEqual(2);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('img', { name: 'Cheque image' })).toBeTruthy();
  });

  it('uploads a photo or PDF and confirms it', async () => {
    const { api, user } = await renderApp('/cheques/chq-1', {
      role: 'editor',
      routes: routesFor(chequeDetail(), { 'POST /api/staff/cheques/chq-1/image': { ok: true } }),
    });
    await screen.findByRole('button', { name: 'Upload photo or PDF' });
    expect(screen.getByText('JPEG, PNG or PDF, up to 10 MB.')).toBeTruthy();
    const input = screen.getByLabelText<HTMLInputElement>('Upload photo or PDF', {
      selector: 'input',
    });
    // PDFs and PNG/JPEG photos can be chosen.
    expect(input.accept.split(',')).toEqual(
      expect.arrayContaining(['image/jpeg', 'image/png', 'application/pdf']),
    );
    const file = new File(['%PDF-1.4'], 'cheque-000101.pdf', { type: 'application/pdf' });
    await user.upload(input, file);
    expect((await screen.findByRole('status')).textContent).toBe('File uploaded.');
    const body = api.last('POST', '/api/staff/cheques/chq-1/image').body;
    expect(body).toBeInstanceOf(FormData);
    expect(((body as FormData).get('file') as File).name).toBe('cheque-000101.pdf');
  });

  it('offers to replace a stored file', async () => {
    await renderApp('/cheques/chq-1', {
      role: 'editor',
      routes: routesFor(chequeDetail({ hasImage: true }), {
        'GET /api/staff/cheques/chq-1/image': () =>
          new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } }),
      }),
    });
    expect(await screen.findByRole('button', { name: 'Replace file' })).toBeTruthy();
  });

  it('requires a bounce reason before bouncing a deposited cheque', async () => {
    const { api, user } = await renderApp('/cheques/chq-1', {
      routes: routesFor(chequeDetail({ status: 'deposited' })),
    });
    const dialog = await openStatusDialog(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Mark bounced' }));
    const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
    expect(confirm).toHaveProperty('disabled', true);
    expect(
      within(dialog).getByText(
        'As stated by the bank, e.g. insufficient funds. The owner is notified immediately.',
      ),
    ).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/Bounce reason/), 'Signature mismatch');
    await user.click(confirm);
    expect(await screen.findByText('Status updated.')).toBeTruthy();
    expect(api.last('POST', '/api/staff/cheques/chq-1/status').body).toEqual({
      to: 'bounced',
      bounceReason: 'Signature mismatch',
    });
  });

  it('replaces a bounced cheque with a new one', async () => {
    const { api, user } = await renderApp('/cheques/chq-1', {
      routes: routesFor(chequeDetail({ status: 'bounced' })),
    });
    const dialog = await openStatusDialog(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Replace with a new cheque' }));
    const fields = within(dialog).getByRole('group', { name: 'Replacement cheque' });
    expect(within(fields).getByLabelText<HTMLInputElement>(/Amount/).value).toBe('23750');
    expect(within(fields).getByLabelText<HTMLInputElement>(/Bank/).value).toBe('Emirates NBD');
    const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
    expect(confirm).toHaveProperty('disabled', true);
    await user.type(within(fields).getByLabelText(/Cheque no\./), '000888');
    await user.clear(within(fields).getByLabelText(/Bank/));
    await user.type(within(fields).getByLabelText(/Bank/), 'Mashreq');
    await user.clear(within(fields).getByLabelText(/Amount/));
    await user.type(within(fields).getByLabelText(/Amount/), '24,000');
    const due = within(fields).getByLabelText(/Due date/);
    await user.clear(due);
    await user.type(due, '2026-11-15');
    await user.click(confirm);
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/cheques/chq-1/status')).toHaveLength(1);
    });
    expect(api.last('POST', '/api/staff/cheques/chq-1/status').body).toEqual({
      to: 'replaced',
      replacement: {
        dueDate: '2026-11-15',
        amountFils: 2_400_000,
        chequeNo: '000888',
        bankName: 'Mashreq',
      },
    });
  });

  it('lets an admin correct a cleared cheque with a reason', async () => {
    const { api, user } = await renderApp('/cheques/chq-1', {
      routes: routesFor(chequeDetail({ status: 'cleared' })),
    });
    const dialog = await openStatusDialog(user);
    expect(
      within(dialog)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual(['Upcoming', 'Mark deposited', 'Mark bounced', 'Cancel cheque']);
    await user.click(within(dialog).getByRole('radio', { name: 'Mark deposited' }));
    const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
    await user.type(within(dialog).getByLabelText(/Admin correction/), 'ok');
    expect(confirm).toHaveProperty('disabled', true);
    await user.type(within(dialog).getByLabelText(/Admin correction/), ' - bank reversed');
    await user.click(confirm);
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/cheques/chq-1/status')).toHaveLength(1);
    });
    expect(api.last('POST', '/api/staff/cheques/chq-1/status').body).toEqual({
      to: 'deposited',
      overrideReason: 'ok - bank reversed',
    });
  });

  it('only explains the final state to an editor', async () => {
    const { user } = await renderApp('/cheques/chq-1', {
      role: 'editor',
      routes: routesFor(chequeDetail({ status: 'cancelled' })),
    });
    const dialog = await openStatusDialog(user);
    expect(within(dialog).queryByRole('radio')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Confirm' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('shows a generic message when the status change fails without an API error', async () => {
    const { user } = await renderApp('/cheques/chq-1', {
      routes: routesFor(chequeDetail(), {
        'POST /api/staff/cheques/chq-1/status': () => Promise.reject(new TypeError('offline')),
      }),
    });
    const dialog = await openStatusDialog(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Mark deposited' }));
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(await within(dialog).findByText('Something went wrong. Please try again.')).toBeTruthy();
  });

  it('hides editing from viewers and shows the error state', async () => {
    await renderApp('/cheques/chq-1', {
      role: 'viewer',
      routes: routesFor(chequeDetail()),
    });
    expect(await screen.findByRole('heading', { name: 'Cheque no. 000101' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change status' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Upload photo or PDF' })).toBeNull();
    cleanup();
    await renderApp('/cheques/chq-1', {
      routes: { 'GET /api/staff/cheques/chq-1': apiError(500, 'internal') },
    });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
