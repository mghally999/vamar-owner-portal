// @vitest-environment jsdom
/** Failed actions that used to be silent: each now says why, and dialogs stay consistent. */
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/test/api';
import { contractDetail, overview, ownerDetail } from '@/test/fixtures';
import { reportSummary, v2Routes } from '@/test/fixtures-v2';
import { staffToday } from '@/test/fixtures-today';
import { renderApp } from '@/test/render';
import { categories } from '@/v2/test-fixtures';
import { renderV2 } from '@/v2/test-render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('failed actions', () => {
  it('overview: a refused renewal shows the notice and stays on the page', async () => {
    const { router, user } = await renderApp('/', {
      role: 'editor',
      routes: v2Routes({
        'GET /api/staff/overview': overview(),
        'GET /api/staff/reports/summary': reportSummary(),
        'GET /api/staff/today': staffToday(),
        'POST /api/staff/contracts/:id/renew': apiError(403, 'forbidden', 'Nope'),
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Renew' }));
    expect((await screen.findByRole('alert', {}, { timeout: 5_000 })).textContent).toContain(
      'You do not have permission to do this.',
    );
    expect(screen.queryByText('Nope')).toBeNull();
    expect(router.state.location.pathname).toBe('/');
  });

  it('contract: a failed termination keeps the dialog open with the reason typed', async () => {
    const { user } = await renderApp('/contracts/con-1', {
      routes: {
        'GET /api/staff/contracts/con-1': contractDetail(),
        'POST /api/staff/contracts/con-1/terminate': () => {
          throw new TypeError('Failed to fetch');
        },
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Terminate' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Reason/), 'Tenant left early');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(
      await within(dialog).findByText(
        'The server could not be reached. Check your connection and try again.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByLabelText(/Reason/)).toHaveProperty('value', 'Tenant left early');
  });

  it('owner: a refused disable keeps the dialog open and says why', async () => {
    // Disabling an owner is the super admin's.
    const { user } = await renderApp('/owners/own-1', {
      routes: {
        'GET /api/staff/owners/own-1': ownerDetail({ holdings: [], devices: [] }),
        'POST /api/staff/owners/own-1/status': apiError(409, 'conflict', 'Busy'),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Disable account' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    // Inline errors go through apiErrorText: an English page keeps the API's own words.
    expect(await within(dialog).findByText('Busy')).toBeTruthy();
    // Enabling again from the page header is a plain action: its failure is the notice.
    cleanup();
    const again = await renderApp('/owners/own-1', {
      routes: {
        'GET /api/staff/owners/own-1': ownerDetail({ status: 'disabled' }),
        'GET /api/staff/attachments': { items: [] },
        'POST /api/staff/owners/own-1/status': apiError(500, 'internal'),
      },
    });
    await again.user.click(await screen.findByRole('button', { name: 'Enable account' }));
    expect((await screen.findByRole('alert')).textContent).toContain('The server had a problem');
  });

  it('categories: a refused deactivation shows the notice', async () => {
    const { api, user } = await renderV2('/expense-categories', {
      routes: {
        'GET /api/staff/expense-categories': { items: categories.filter((c) => c.active) },
        'PATCH /api/staff/expense-categories/:id': apiError(409, 'conflict', 'In use'),
      },
    });
    const row = (await screen.findByText('Plumbing')).closest('tr');
    if (!row) throw new Error('no row');
    await user.click(within(row).getByRole('button', { name: 'Deactivate' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'This change conflicts with existing data.',
    );
    expect(api.to('PATCH', '/api/staff/expense-categories/cat-plumb')).toHaveLength(1);
    expect(screen.queryByText('In use')).toBeNull();
  });
});
