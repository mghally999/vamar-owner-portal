// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, type ApiCall } from '@/test/api';
import { attachment } from '@/test/fixtures-v2';
import { tenant } from '@/test/fixtures';
import { tenantDetail, tenantRow } from '@/test/fixtures-people';
import { at, renderApp } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROWS = [
  tenantRow(),
  tenantRow({
    id: 'ten-2',
    name: 'John Miller',
    phone: null,
    email: null,
    company: null,
    emiratesId: null,
    contractsCount: 0,
    currentContract: null,
  }),
];

function detailRoutes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/tenants/ten-1': tenantDetail(),
    'GET /api/staff/attachments': (c: ApiCall) =>
      c.query['entityType'] === 'tenant' && c.query['entityId'] === 'ten-1'
        ? {
            items: [
              attachment({
                id: 'att-pp',
                fileName: 'passport.pdf',
                mime: 'application/pdf',
                docKind: 'passport',
              }),
            ],
          }
        : { items: [] },
    ...extra,
  };
}

describe('TenantsPage', () => {
  it('lists tenants with how to reach them and the unit they rent now, and searches', async () => {
    const { api, user } = await renderApp('/tenants', {
      routes: {
        'GET /api/staff/tenants': (c: ApiCall) =>
          c.query['search'] === '784' ? { items: [ROWS[0]] } : { items: ROWS },
      },
    });
    expect(await screen.findByRole('heading', { name: 'Tenants' })).toBeTruthy();
    const sara = await screen.findByRole('link', { name: 'Sara Khan' });
    expect(sara.getAttribute('href')).toBe('/tenants/ten-1');
    const row = sara.closest('tr');
    if (!row) throw new Error('no row');
    expect(within(row).getByText('Khan Trading LLC')).toBeTruthy();
    for (const text of ['+971551112222', 'sara.khan@example.com', '784-1990-1234567-1'])
      expect(within(row).getByText(text).getAttribute('dir')).toBe('ltr');
    expect(
      within(row).getByRole('link', { name: 'Al Noor Tower · 801' }).getAttribute('href'),
    ).toBe('/contracts/con-1');
    expect(within(row).getByText('2')).toBeTruthy();
    const john = screen.getByRole('link', { name: 'John Miller' }).closest('tr');
    if (!john) throw new Error('no row');
    expect(within(john).getByText('No active contract')).toBeTruthy();

    await user.type(screen.getByRole('textbox', { name: 'Search' }), '784');
    await vi.waitFor(() => {
      expect(api.last('GET', '/api/staff/tenants').query).toEqual({ search: '784' });
    });
    await vi.waitFor(() => {
      expect(screen.queryByRole('link', { name: 'John Miller' })).toBeNull();
    });
  });

  it('says when there are no tenants or none match, and shows the error state', async () => {
    const { user } = await renderApp('/tenants', {
      routes: { 'GET /api/staff/tenants': { items: [] } },
    });
    expect(
      await screen.findByText('No tenants yet. Tenants are added with their contracts, or here.'),
    ).toBeTruthy();
    // The empty state offers to add the first one.
    expect(screen.getAllByRole('button', { name: 'New tenant' })).toHaveLength(2);
    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'zzz');
    expect(await screen.findByText('No tenants match your search.')).toBeTruthy();
    cleanup();
    await renderApp('/tenants', {
      role: 'viewer',
      routes: { 'GET /api/staff/tenants': apiError(500, 'internal') },
    });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New tenant' })).toBeNull();
  });

  it('adds a tenant with the shared checks and opens their page', async () => {
    const { api, user, router } = await renderApp('/tenants', {
      role: 'editor',
      routes: {
        'GET /api/staff/tenants': { items: [] },
        'POST /api/staff/tenants': tenant({ id: 'ten-9', name: 'Lina Haddad' }),
        ...detailRoutes({
          'GET /api/staff/tenants/ten-9': tenantDetail({ id: 'ten-9', name: 'Lina Haddad' }),
        }),
      },
    });
    await user.click(at(await screen.findAllByRole('button', { name: 'New tenant' }), 0));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await within(dialog).findByText('This field is required.')).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^Tenant name/), 'Lina Haddad');
    await user.type(within(dialog).getByLabelText(/^Mobile/), '0501');
    await user.type(within(dialog).getByLabelText(/^Passport number/), 'P1');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(
      await within(dialog).findByText(
        'Enter a UAE mobile number in international format, such as +971501234567.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText('This value is not valid. Please check it.')).toBeTruthy();
    expect(api.to('POST', '/api/staff/tenants')).toHaveLength(0);

    const mobile = within(dialog).getByLabelText(/^Mobile/);
    await user.clear(mobile);
    await user.type(mobile, '+971507778888');
    const passport = within(dialog).getByLabelText(/^Passport number/);
    await user.clear(passport);
    await user.type(passport, 'LB123456');
    await user.type(within(dialog).getByLabelText(/^Email/), 'lina@example.com');
    await user.type(within(dialog).getByLabelText(/^Emirates ID number/), '784-1992-1111111-1');
    await user.type(within(dialog).getByLabelText(/^Nationality/), 'Lebanese');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe('/tenants/ten-9');
    });
    expect(api.last('POST', '/api/staff/tenants').body).toEqual({
      name: 'Lina Haddad',
      phone: '+971507778888',
      email: 'lina@example.com',
      company: null,
      emiratesId: '784-1992-1111111-1',
      passportNo: 'LB123456',
      nationality: 'Lebanese',
      notes: '',
    });
  });
});

describe('TenantDetailPage', () => {
  it('shows the tenant, their contracts linking to each contract, and their files', async () => {
    await renderApp('/tenants/ten-1', { routes: detailRoutes() });
    expect(await screen.findByRole('heading', { name: 'Sara Khan' })).toBeTruthy();
    expect(await screen.findByText('Pakistani')).toBeTruthy();
    for (const text of ['+971551112222', 'sara.khan@example.com', '784-1990-1234567-1', 'P9876543'])
      expect(screen.getByText(text).getAttribute('dir')).toBe('ltr');
    expect(screen.getByText('Pays by bank transfer when a cheque is late.')).toBeTruthy();
    const contracts = screen.getAllByRole('link', { name: 'Al Noor Tower · 801' });
    expect(contracts.map((a) => a.getAttribute('href'))).toEqual([
      '/contracts/con-1',
      '/contracts/con-0',
    ]);
    expect(screen.getByText('1 Jan 2026')).toBeTruthy();
    expect(screen.getByText('31 Dec 2025')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'passport.pdf' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Document type of passport.pdf' })).toHaveProperty(
      'value',
      'passport',
    );
  });

  it('edits the tenant and uploads their files as data entry', async () => {
    const { api, user } = await renderApp('/tenants/ten-1', {
      role: 'editor',
      routes: detailRoutes({
        'PATCH /api/staff/tenants/ten-1': (c: ApiCall) => tenant(c.body as object),
        'POST /api/staff/attachments': attachment({ id: 'att-new' }),
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = await screen.findByRole('dialog');
    const email = within(dialog).getByLabelText(/^Email/);
    expect(email).toHaveProperty('value', 'sara.khan@example.com');
    await user.clear(email);
    await user.clear(within(dialog).getByLabelText(/^Nationality/));
    await user.type(within(dialog).getByLabelText(/^Nationality/), 'British');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Details saved.')).toBeTruthy();
    expect(api.last('PATCH', '/api/staff/tenants/ten-1').body).toEqual({
      name: 'Sara Khan',
      phone: '+971551112222',
      email: null,
      company: 'Khan Trading LLC',
      emiratesId: '784-1990-1234567-1',
      passportNo: 'P9876543',
      nationality: 'British',
      notes: 'Pays by bank transfer when a cheque is late.',
    });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Document type' }), 'visa');
    await user.upload(screen.getByLabelText('Upload files'), [
      new File(['a'], 'visa.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'eid.pdf', { type: 'application/pdf' }),
    ]);
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/attachments')).toHaveLength(2);
    });
    const form = api.last('POST', '/api/staff/attachments').body as FormData;
    expect(form.get('entityType')).toBe('tenant');
    expect(form.get('entityId')).toBe('ten-1');
    expect(form.get('docKind')).toBe('visa');
  });

  it('shows a viewer no edit or upload, says when there are no contracts, in Arabic', async () => {
    await renderApp('/tenants/ten-1', {
      role: 'viewer',
      lang: 'ar',
      routes: detailRoutes({
        'GET /api/staff/tenants/ten-1': tenantDetail({ contracts: [], notes: '' }),
      }),
    });
    expect(await screen.findByText('لا توجد عقود لهذا المستأجر بعد.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'الهوية والتواصل' })).toBeTruthy();
    expect(await screen.findByText('جواز السفر')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'تعديل البيانات' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'رفع ملفات' })).toBeNull();
  });

  it('says when the tenant does not exist, and retries other failures', async () => {
    await renderApp('/tenants/missing', {
      routes: { 'GET /api/staff/tenants/missing': apiError(404, 'not_found', 'Tenant') },
    });
    const empty = (await screen.findByText('This tenant does not exist or was removed.')).closest(
      'div',
    );
    if (!empty) throw new Error('no empty state');
    expect(within(empty).getByRole('link', { name: 'Tenants' }).getAttribute('href')).toBe(
      '/tenants',
    );
    cleanup();
    await renderApp('/tenants/ten-1', {
      routes: { 'GET /api/staff/tenants/ten-1': apiError(500, 'internal') },
    });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
