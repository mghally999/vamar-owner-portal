// @vitest-environment jsdom
/**
 * The owner page beyond holdings and devices: the identity and bank details, their edit form,
 * the owner's documents, and the app access card (who may do what).
 */
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, type ApiCall } from '@/test/api';
import { attachment } from '@/test/fixtures-v2';
import { ownerDetail } from '@/test/fixtures';
import { renderApp } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PROFILE = {
  altPhone: '+971559998888',
  emiratesId: '784-1985-1234567-1',
  passportNo: 'N1234567',
  nationality: 'Emirati',
  address: 'Villa 12, Jumeirah 1',
  bankName: 'Emirates NBD',
  bankAccountName: 'A. Al Mansouri',
  iban: 'AE070331234567890123456',
  bankAccountNo: '1012345678901',
  notes: 'Prefers calls after 4 pm.',
};

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/owners/own-1': ownerDetail(PROFILE),
    'GET /api/staff/attachments': (c: ApiCall) =>
      c.query['entityType'] === 'owner' && c.query['entityId'] === 'own-1'
        ? {
            items: [
              attachment({
                id: 'att-eid',
                fileName: 'emirates-id.pdf',
                mime: 'application/pdf',
                docKind: 'emirates_id',
              }),
            ],
          }
        : { items: [] },
    ...extra,
  };
}

/** The /download page of the address the dashboard talks to (the page's own origin in tests). */
const DOWNLOAD = `${window.location.origin}/download`;

function section(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  const el = heading.closest('section');
  if (!el) throw new Error(`no section ${title}`);
  return el;
}

describe('Owner profile', () => {
  it('shows the identity and bank details, the IBAN in groups of four, numbers left to right', async () => {
    await renderApp('/owners/own-1', { routes: routes() });
    expect(await screen.findByText('Villa 12, Jumeirah 1')).toBeTruthy();
    const identity = section('Identity and contact');
    for (const text of ['+971559998888', '784-1985-1234567-1', 'N1234567']) {
      const value = within(identity).getByText(text);
      expect(value.tagName).toBe('BDI');
      expect(value.getAttribute('dir')).toBe('ltr');
    }
    expect(within(identity).getByText('Emirati')).toBeTruthy();
    expect(within(identity).getByText('Villa 12, Jumeirah 1')).toBeTruthy();
    const bank = section('Bank details');
    expect(within(bank).getByText('Emirates NBD')).toBeTruthy();
    expect(within(bank).getByText('A. Al Mansouri')).toBeTruthy();
    const iban = within(bank).getByText('AE07 0331 2345 6789 0123 456');
    expect(iban.getAttribute('dir')).toBe('ltr');
    expect(within(bank).getByText('1012345678901')).toBeTruthy();
    expect(
      within(section('Notes (staff only)')).getByText('Prefers calls after 4 pm.'),
    ).toBeTruthy();
    // The owner's documents with their kinds.
    const docs = section('Documents');
    expect(await within(docs).findByRole('button', { name: 'emirates-id.pdf' })).toBeTruthy();
    expect(
      within(docs).getByRole('combobox', { name: 'Document type of emirates-id.pdf' }),
    ).toHaveProperty('value', 'emirates_id');
  });

  it('shows the details in Arabic with the numbers still left to right', async () => {
    await renderApp('/owners/own-1', { lang: 'ar', routes: routes() });
    expect(await screen.findByRole('heading', { name: 'الهوية والتواصل' })).toBeTruthy();
    expect(screen.getByText('رقم الهوية الإماراتية')).toBeTruthy();
    expect(screen.getByText('AE07 0331 2345 6789 0123 456').getAttribute('dir')).toBe('ltr');
    expect(screen.getByRole('heading', { name: 'البيانات البنكية' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'الدخول إلى التطبيق' })).toBeTruthy();
  });

  it('says when there are no bank details', async () => {
    await renderApp('/owners/own-1', {
      routes: routes({ 'GET /api/staff/owners/own-1': ownerDetail() }),
    });
    expect(await screen.findByText('No bank details yet.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Notes (staff only)' })).toBeNull();
  });

  it('edits the profile with the shared checks and saves it', async () => {
    const { api, user } = await renderApp('/owners/own-1', {
      role: 'editor',
      routes: routes({
        'PATCH /api/staff/owners/own-1': (c: ApiCall) => ownerDetail(c.body as object),
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/^Name \(English\)/)).toHaveProperty(
      'value',
      'Ahmed Al Mansouri',
    );
    const iban = within(dialog).getByLabelText(/^IBAN/);
    expect(iban).toHaveProperty('value', 'AE070331234567890123456');
    const eid = within(dialog).getByLabelText(/^Emirates ID number/);
    const alt = within(dialog).getByLabelText(/^Other mobile/);

    // Wrong values are refused before anything is sent, in words, not zod's.
    await user.clear(iban);
    await user.type(iban, 'AE07 12');
    await user.clear(eid);
    await user.type(eid, 'abc');
    await user.clear(alt);
    await user.type(alt, '0501');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(
      (await within(dialog).findAllByText('This value is not valid. Please check it.')).length,
    ).toBe(2);
    expect(
      within(dialog).getByText(
        'Enter a UAE mobile number in international format, such as +971501234567.',
      ),
    ).toBeTruthy();
    expect(api.to('PATCH', '/api/staff/owners/own-1')).toHaveLength(0);

    // Typed with spaces and in lower case; emptied fields are cleared.
    await user.clear(iban);
    await user.type(iban, 'ae07 0331 2345 6789 0123 999');
    await user.clear(eid);
    await user.type(eid, '784-1990-7654321-2');
    await user.clear(alt);
    await user.clear(within(dialog).getByLabelText(/^Passport number/));
    await user.clear(within(dialog).getByLabelText(/^Notes/));
    await user.type(within(dialog).getByLabelText(/^Notes/), 'Second home in Abu Dhabi');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Details saved.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.last('PATCH', '/api/staff/owners/own-1').body).toEqual({
      nameAr: 'أحمد المنصوري',
      nameEn: 'Ahmed Al Mansouri',
      email: 'ahmed@example.ae',
      preferredLang: 'ar',
      altPhone: null,
      emiratesId: '784-1990-7654321-2',
      passportNo: null,
      nationality: 'Emirati',
      address: 'Villa 12, Jumeirah 1',
      bankName: 'Emirates NBD',
      bankAccountName: 'A. Al Mansouri',
      iban: 'AE070331234567890123999',
      bankAccountNo: '1012345678901',
      notes: 'Second home in Abu Dhabi',
    });
  });

  it('keeps the dialog open and says why a save was refused, then cancels', async () => {
    const { user } = await renderApp('/owners/own-1', {
      routes: routes({
        'PATCH /api/staff/owners/own-1': apiError(422, 'validation', 'Invalid IBAN'),
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Invalid IBAN');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('lets data entry keep the profile and the files, but not give access to the app', async () => {
    await renderApp('/owners/own-1', { role: 'editor', routes: routes() });
    expect(await screen.findByRole('button', { name: 'Edit details' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Upload files' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change phone number' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disable account' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enable account' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'App access' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Send on WhatsApp' })).toBeNull();
  });

  it('shows a viewer the details and files without any change', async () => {
    await renderApp('/owners/own-1', { role: 'viewer', routes: routes() });
    expect(await screen.findByRole('button', { name: 'emirates-id.pdf' })).toBeTruthy();
    expect(screen.getByText('Emirates ID')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Upload files' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disable account' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'App access' })).toBeNull();
  });

  it('uploads owner documents with their kind and lists them again', async () => {
    let uploaded = false;
    const { api, user } = await renderApp('/owners/own-1', {
      role: 'editor',
      routes: routes({
        'GET /api/staff/attachments': () => ({
          items: uploaded
            ? [attachment({ id: 'att-pp', fileName: 'passport.jpg', docKind: 'passport' })]
            : [],
        }),
        'POST /api/staff/attachments': () => {
          uploaded = true;
          return attachment({ id: 'att-pp' });
        },
      }),
    });
    expect(
      await screen.findByText(
        'No documents yet. Upload the Emirates ID, passport, agreements and other files.',
      ),
    ).toBeTruthy();
    const docs = section('Documents');
    await user.selectOptions(
      within(docs).getByRole('combobox', { name: 'Document type' }),
      'passport',
    );
    await user.upload(within(docs).getByLabelText('Upload files'), [
      new File(['a'], 'passport.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'visa.pdf', { type: 'application/pdf' }),
    ]);
    expect(await within(docs).findByRole('button', { name: 'passport.jpg' })).toBeTruthy();
    const posts = api.to('POST', '/api/staff/attachments');
    expect(posts).toHaveLength(2);
    expect(posts.map((c) => (c.body as FormData).get('entityType'))).toEqual(['owner', 'owner']);
    expect(posts.map((c) => (c.body as FormData).get('docKind'))).toEqual(['passport', 'passport']);
  });
});

describe('App access card', () => {
  it('gives the admin the install link to copy or send on WhatsApp', async () => {
    const { user } = await renderApp('/owners/own-1', { routes: routes() });
    expect(await screen.findByRole('heading', { name: 'App access' })).toBeTruthy();
    const card = section('App access');
    expect(within(card).getByText('+971501234567').getAttribute('dir')).toBe('ltr');
    expect(within(card).getByText('Active')).toBeTruthy();
    const link = within(card).getByLabelText(/Install link/);
    // The /download page of the address the dashboard talks to (the same origin here).
    expect(link).toHaveProperty('value', DOWNLOAD);

    const wa = within(card).getByRole('link', { name: 'Send on WhatsApp' });
    const url = new URL(wa.getAttribute('href') ?? '');
    expect(url.origin + url.pathname).toBe('https://wa.me/971501234567');
    const text = url.searchParams.get('text') ?? '';
    expect(text).toContain('مرحباً أحمد المنصوري');
    expect(text).toContain('Hello Ahmed Al Mansouri,');
    expect(text.split(DOWNLOAD)).toHaveLength(3);
    expect(text).toContain('Sign in with your mobile number +971501234567.');
    expect(wa.getAttribute('target')).toBe('_blank');
    expect(wa.getAttribute('rel')).toContain('noopener');

    await user.click(within(card).getByRole('button', { name: 'Copy link' }));
    expect(await within(card).findByText('Link copied.')).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe(DOWNLOAD);
  });

  it('says when copying is not possible, and warns about a disabled account', async () => {
    const { user } = await renderApp('/owners/own-1', {
      routes: routes({
        'GET /api/staff/owners/own-1': ownerDetail({ ...PROFILE, status: 'disabled' }),
      }),
    });
    expect(
      await screen.findByText('This account is disabled. Enable it before sending the link.'),
    ).toBeTruthy();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(
      await screen.findByText('The link could not be copied. Select it and copy it by hand.'),
    ).toBeTruthy();
  });
});
