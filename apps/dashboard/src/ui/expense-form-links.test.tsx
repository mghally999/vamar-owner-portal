// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiCall } from '@/test/api';
import { building, buildingDetail } from '@/test/fixtures';
import { expenseDetail, expenseRow, v2Routes } from '@/test/fixtures-v2';
import { pickOption, renderApp } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

const routes = (extra: Record<string, unknown> = {}) =>
  v2Routes({
    'GET /api/staff/buildings': { items: [building()] },
    'GET /api/staff/buildings/:id': buildingDetail(),
    'POST /api/staff/expenses/preview-allocation': { method: 'by_ownership', items: [] },
    'POST /api/staff/expenses/warnings': { duplicateInvoice: null, outlier: null },
    ...extra,
  });

describe('ExpenseForm links and rules', () => {
  it('"Add legal fee" saves the expense linked to its dispute', async () => {
    const { api, user } = await renderApp('/expenses/new?disputeId=dsp-1', {
      role: 'editor',
      routes: routes({
        'POST /api/staff/expenses': (c: ApiCall) => ({
          ...expenseRow({ id: 'exp-new', status: 'draft' }),
          ...(c.body as object),
        }),
      }),
    });
    await screen.findByText('New expense', undefined, { timeout: 90_000 });
    await pickOption(user, screen.getByRole('combobox', { name: /^Building/ }), 'bld-1');
    await user.selectOptions(screen.getByRole('combobox', { name: /^Category/ }), 'cat-lift');
    await user.click(screen.getByRole('textbox', { name: /^Reason \(Arabic\)/ }));
    await user.paste('أتعاب محاماة');
    await user.click(screen.getByRole('textbox', { name: /^Reason \(English\)/ }));
    await user.paste('Lawyer fee');
    await user.click(screen.getByRole('textbox', { name: /^Amount before VAT/ }));
    await user.paste('2500');
    await user.click(screen.getByRole('button', { name: 'Save as draft' }));
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/expenses')).toHaveLength(1);
    });
    expect(api.last('POST', '/api/staff/expenses').body).toMatchObject({ disputeId: 'dsp-1' });
  });

  it('a saved unit expense switched to the building leaves the single unit method behind', async () => {
    const draft = expenseDetail({
      id: 'exp-3',
      status: 'draft',
      scope: 'unit',
      unitId: 'unit-801',
      allocationMethod: 'single_unit',
      allocations: [],
      attachments: [],
      postedByName: null,
      postedAt: null,
    });
    const { api, user } = await renderApp('/expenses/exp-3', {
      role: 'editor',
      routes: routes({
        'GET /api/staff/expenses/:id': draft,
        'PATCH /api/staff/expenses/:id': expenseRow({ id: 'exp-3', status: 'draft' }),
      }),
    });
    await user.click(await screen.findByRole('radio', { name: 'Whole building' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => {
      expect(api.to('PATCH', '/api/staff/expenses/exp-3')).toHaveLength(1);
    });
    const body = api.last('PATCH', '/api/staff/expenses/exp-3').body as Record<string, unknown>;
    expect(body['scope']).toBe('building');
    expect(body['unitId']).toBeNull();
    // Automatic split: no method sent, which the API accepts for a building expense.
    expect(body['allocationMethod']).toBeUndefined();
  });

  it('a new vendor phone typed in local format is sent in E.164', async () => {
    const { api, user } = await renderApp('/expenses/new', {
      role: 'editor',
      routes: routes({
        'POST /api/staff/vendors': { id: 'ven-9', name: 'Desert Cleaning', phone: null, trn: null },
      }),
    });
    await screen.findByText('New expense', undefined, { timeout: 90_000 });
    await user.click(screen.getByRole('button', { name: 'New vendor' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('textbox', { name: /^Vendor name/ }));
    await user.paste('Desert Cleaning');
    await user.click(within(dialog).getByRole('textbox', { name: /^Phone/ }));
    await user.paste('050 111 2222');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/vendors')).toHaveLength(1);
    });
    expect(api.last('POST', '/api/staff/vendors').body).toMatchObject({ phone: '+971501112222' });
  });
});
