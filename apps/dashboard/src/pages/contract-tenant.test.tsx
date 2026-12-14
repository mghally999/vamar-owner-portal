// @vitest-environment jsdom
/** The tenant on the contract page: their details, their files and the way to their page. */
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall } from '@/test/api';
import { contractDetail, tenant } from '@/test/fixtures';
import { attachment } from '@/test/fixtures-v2';
import { renderApp } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SARA = tenant({
  email: 'sara.khan@example.com',
  company: 'Khan Trading LLC',
  emiratesId: '784-1990-1234567-1',
  passportNo: 'P9876543',
  nationality: 'Pakistani',
});

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/contracts/con-1': contractDetail({ tenant: SARA }),
    'GET /api/staff/attachments': (c: ApiCall) =>
      c.query['entityType'] === 'contract'
        ? {
            items: [
              attachment({
                id: 'att-lease',
                fileName: 'signed-lease.pdf',
                mime: 'application/pdf',
                docKind: 'tenancy_contract',
              }),
            ],
          }
        : c.query['entityType'] === 'tenant' && c.query['entityId'] === 'ten-1'
          ? {
              items: [
                attachment({
                  id: 'att-eid',
                  fileName: 'sara-eid.pdf',
                  mime: 'application/pdf',
                  docKind: 'emirates_id',
                }),
              ],
            }
          : { items: [] },
    ...extra,
  };
}

function section(title: string): HTMLElement {
  const el = screen.getByRole('heading', { name: title }).closest('section');
  if (!el) throw new Error(`no section ${title}`);
  return el;
}

describe('Contract page, tenant', () => {
  it("shows the tenant's details left to right where needed, their files and their page", async () => {
    await renderApp('/contracts/con-1', { routes: routes() });
    expect(await screen.findByText('Pakistani')).toBeTruthy();
    const card = section('Tenant');
    expect(within(card).getByText('Sara Khan')).toBeTruthy();
    expect(within(card).getByText('Khan Trading LLC')).toBeTruthy();
    for (const text of ['+971551112222', 'sara.khan@example.com', '784-1990-1234567-1', 'P9876543'])
      expect(within(card).getByText(text).getAttribute('dir')).toBe('ltr');
    expect(within(card).getByRole('link', { name: 'Tenant page' }).getAttribute('href')).toBe(
      '/tenants/ten-1',
    );
    const files = section("Tenant's files");
    expect(await within(files).findByRole('button', { name: 'sara-eid.pdf' })).toBeTruthy();
    expect(within(files).getByRole('button', { name: 'Download sara-eid.pdf' })).toBeTruthy();
  });

  it("keeps the contract's own files (signed lease, Ejari) and lets data entry add them", async () => {
    const { api, user } = await renderApp('/contracts/con-1', {
      role: 'editor',
      routes: routes({ 'POST /api/staff/attachments': attachment({ id: 'att-new' }) }),
    });
    const files = await vi.waitFor(() => section('Contract files'));
    expect(await within(files).findByRole('button', { name: 'signed-lease.pdf' })).toBeTruthy();
    await user.upload(await within(files).findByLabelText('Upload files'), [
      new File(['%PDF'], 'ejari.pdf', { type: 'application/pdf' }),
    ]);
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/attachments')).toHaveLength(1);
    });
    const form = api.last('POST', '/api/staff/attachments').body as FormData;
    expect(form.get('entityType')).toBe('contract');
    expect(form.get('entityId')).toBe('con-1');
  });

  it('lets data entry add tenant files from the contract, and shows a viewer the files only', async () => {
    const { api, user } = await renderApp('/contracts/con-1', {
      role: 'editor',
      routes: routes({ 'POST /api/staff/attachments': attachment({ id: 'att-new' }) }),
    });
    const files = await vi.waitFor(() => section("Tenant's files"));
    await user.upload(await within(files).findByLabelText('Upload files'), [
      new File(['a'], 'passport.jpg', { type: 'image/jpeg' }),
    ]);
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/attachments')).toHaveLength(1);
    });
    const form = api.last('POST', '/api/staff/attachments').body as FormData;
    expect(form.get('entityType')).toBe('tenant');
    expect(form.get('entityId')).toBe('ten-1');

    cleanup();
    await renderApp('/contracts/con-1', {
      role: 'viewer',
      lang: 'ar',
      routes: routes({ 'GET /api/staff/attachments': { items: [] } }),
    });
    expect(await screen.findByText('لا توجد ملفات لهذا المستأجر بعد.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'صفحة المستأجر' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'رفع ملفات' })).toBeNull();
  });

  it('leaves the section out when the contract has no tenant', async () => {
    await renderApp('/contracts/con-1', {
      routes: routes({ 'GET /api/staff/contracts/con-1': contractDetail({ tenant: null }) }),
    });
    expect(await screen.findByText('Parking bay 14 included.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Tenant page' })).toBeNull();
    expect(screen.queryByRole('heading', { name: "Tenant's files" })).toBeNull();
  });
});
