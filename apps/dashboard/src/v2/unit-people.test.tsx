// @vitest-environment jsdom
/** The unit page's "Owner and tenant" section: owners with their contact, the current tenant. */
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/test/api';
import { ownerDetail } from '@/test/fixtures';
import { tenantDetail } from '@/test/fixtures-people';
import { unitRecord } from './test-fixtures';
import { renderV2 } from './test-render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TWO_OWNERS = unitRecord({
  owners: [
    {
      ownerId: 'own-1',
      nameAr: 'أحمد المنصوري',
      nameEn: 'Ahmed Al Mansouri',
      shareBp: 6000,
      fromDate: '2022-01-01',
    },
    {
      ownerId: 'own-2',
      nameAr: 'فاطمة الزرعوني',
      nameEn: 'Fatima Al Zarooni',
      shareBp: 4000,
      fromDate: '2023-03-01',
    },
  ],
  contracts: [
    {
      id: 'con-0',
      startDate: '2025-01-01',
      endDate: '2025-12-31',
      annualRentFils: 9_000_000,
      chequeCount: 4,
      status: 'renewed',
      tenantId: 'ten-0',
      tenantName: 'Old Tenant',
    },
    ...unitRecord().contracts,
  ],
});

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/units/unit-801': TWO_OWNERS,
    'GET /api/staff/units/unit-801/status-history': { items: [] },
    'GET /api/staff/units/unit-801/timeline': { items: [], nextCursor: null },
    'GET /api/staff/owners/own-1': ownerDetail(),
    'GET /api/staff/owners/own-2': ownerDetail({
      id: 'own-2',
      phoneE164: '+971502223333',
      email: null,
    }),
    'GET /api/staff/tenants/ten-1': tenantDetail(),
    ...extra,
  };
}

function section(name = 'Owner and tenant'): HTMLElement {
  const el = screen.getByRole('heading', { name }).closest('section');
  if (!el) throw new Error('no section');
  return el;
}

describe('Unit page, owner and tenant', () => {
  it('shows each owner with share and contact, and the current tenant with their contract', async () => {
    const { api } = await renderV2('/units/unit-801', { routes: routes() });
    expect(await screen.findByText('784-1990-1234567-1')).toBeTruthy();
    const people = section();
    const ahmed = within(people).getByRole('link', { name: 'Ahmed Al Mansouri' });
    expect(ahmed.getAttribute('href')).toBe('/owners/own-1');
    expect(within(people).getByText(/Share 60%/)).toBeTruthy();
    expect(within(people).getByText(/Share 40%/)).toBeTruthy();
    expect(await within(people).findByText('+971501234567')).toBeTruthy();
    expect(within(people).getByText('ahmed@example.ae').getAttribute('dir')).toBe('ltr');
    expect(within(people).getByText('+971502223333').getAttribute('dir')).toBe('ltr');
    expect(
      within(people).getByRole('link', { name: 'Fatima Al Zarooni' }).getAttribute('href'),
    ).toBe('/owners/own-2');

    // The active contract's tenant, not the earlier one.
    const tenantLink = within(people).getByRole('link', { name: 'Tenant page: Sara Khan' });
    expect(tenantLink.getAttribute('href')).toBe('/tenants/ten-1');
    expect(within(people).queryByText('Old Tenant')).toBeNull();
    expect(within(people).getByText('+971551112222').getAttribute('dir')).toBe('ltr');
    expect(within(people).getByText('sara.khan@example.com')).toBeTruthy();
    expect(within(people).getByText('784-1990-1234567-1').getAttribute('dir')).toBe('ltr');
    expect(
      within(people)
        .getByRole('link', { name: /Current contract/ })
        .getAttribute('href'),
    ).toBe('/contracts/con-1');
    expect(api.to('GET', '/api/staff/tenants/ten-0')).toHaveLength(0);
  });

  it('says when there is no current tenant, in Arabic, and shows dashes for details it could not load', async () => {
    await renderV2('/units/unit-801', {
      lang: 'ar',
      routes: routes({
        'GET /api/staff/units/unit-801': unitRecord({
          contracts: TWO_OWNERS.contracts.filter((c) => c.status !== 'active'),
        }),
        'GET /api/staff/owners/own-1': apiError(500, 'internal'),
      }),
    });
    expect(await screen.findByRole('heading', { name: 'المالك والمستأجر' })).toBeTruthy();
    expect(await screen.findByText('لا يوجد مستأجر حالياً.')).toBeTruthy();
    const people = section('المالك والمستأجر');
    expect(within(people).getByRole('link', { name: 'أحمد المنصوري' })).toBeTruthy();
    await vi.waitFor(() => {
      expect(within(people).getAllByText('—')).toHaveLength(2);
    });
  });
});
