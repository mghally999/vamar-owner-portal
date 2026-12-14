// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/test/api';
import { staffRow } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import { roleLabel } from './staff';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const STAFF = [
  staffRow({
    id: 'staff-me',
    name: 'Mariam Haddad',
    email: 'mariam@vamar.ae',
    role: 'admin',
    totpEnabled: true,
    totpRequired: true,
  }),
  staffRow(),
  staffRow({ id: 'stf-3', name: 'Layla Hassan', email: 'layla@vamar.ae', active: false }),
  staffRow({ id: 'stf-4', name: 'Read Only', email: 'viewer@vamar.ae', role: 'viewer' }),
];

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/staff/staff': { items: STAFF },
    'PATCH /api/staff/staff/:id': { ok: true },
    'POST /api/staff/staff/:id/reset-totp': { ok: true },
    'POST /api/staff/staff': { id: 'stf-9' },
    ...extra,
  };
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name, { selector: 'td' }).closest('tr');
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

describe('admin-only pages opened by address', () => {
  it.each([
    ['/staff', 'Staff users', 'GET /api/staff/staff'],
    ['/audit', 'Audit log', 'GET /api/staff/audit'],
  ])('%s shows the admins-only message to data entry staff', async (path, title, request) => {
    const { api } = await renderApp(path, { role: 'editor' });
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
    expect(screen.getByText('Only an admin can open this page.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Invite staff' })).toBeNull();
    expect(screen.queryByText(/database may be waking up/)).toBeNull();
    const [method, url] = request.split(' ');
    expect(api.to(method ?? '', url ?? '')).toEqual([]);
  });

  it('says so in Arabic', async () => {
    await renderApp('/audit', { role: 'viewer', lang: 'ar' });
    expect(await screen.findByText('هذه الصفحة متاحة للمديرين فقط.')).toBeTruthy();
    expect(screen.queryByText('المدير وحده يستطيع تغيير هذا.')).toBeNull();
  });

  it('a 403 from the API shows the permission message, not the waking database', async () => {
    await renderApp('/staff', {
      routes: { 'GET /api/staff/staff': apiError(403, 'forbidden', 'Requires admin role') },
    });
    expect(await screen.findByText('You do not have permission to do this.')).toBeTruthy();
    expect(screen.queryByText(/database may be waking up/)).toBeNull();
  });
});

describe('StaffPage', () => {
  it('lists staff without API-only viewers and protects the signed-in admin', async () => {
    await renderApp('/staff', { routes: routes() });
    await screen.findByText('omar@vamar.ae');
    expect(screen.queryByText('viewer@vamar.ae')).toBeNull();

    const me = rowOf('Mariam Haddad');
    expect(within(me).getByRole('combobox')).toHaveProperty('disabled', true);
    expect(within(me).getByRole('checkbox')).toHaveProperty('disabled', true);
    expect(within(me).getByText('Set up')).toBeTruthy();
    expect(within(me).getByText(/Required/)).toBeTruthy();
    expect(within(me).queryByRole('button', { name: 'Deactivate' })).toBeNull();

    const omar = rowOf('Omar Saeed');
    expect(within(omar).getByText('Not set up')).toBeTruthy();
    expect(within(omar).getByText(/Off \(trial\)/)).toBeTruthy();
    expect(within(omar).getByRole('combobox')).toHaveProperty('value', 'editor');
    expect(within(rowOf('Layla Hassan')).getByText('Deactivated')).toBeTruthy();
  });

  it('changes role, 2-step requirement and active state', async () => {
    const { api, user } = await renderApp('/staff', { routes: routes() });
    await screen.findByText('omar@vamar.ae');
    const omar = rowOf('Omar Saeed');
    await user.selectOptions(
      within(omar).getByRole('combobox', { name: 'Role: Omar Saeed' }),
      'admin',
    );
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/staff/stf-2').body).toEqual({ role: 'admin' });
    });
    await user.click(within(omar).getByRole('checkbox'));
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/staff/stf-2').body).toEqual({ totpRequired: true });
    });
    // Deactivating signs the person out everywhere, so it is confirmed first.
    await user.click(within(omar).getByRole('button', { name: 'Deactivate' }));
    const confirm = await screen.findByRole('dialog');
    expect(within(confirm).getByText(/signed out on every device/)).toBeTruthy();
    expect(api.to('PATCH', '/api/staff/staff/stf-2')).toHaveLength(2);
    await user.click(within(confirm).getByRole('button', { name: 'Deactivate' }));
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/staff/stf-2').body).toEqual({ active: false });
    });
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await user.click(within(rowOf('Layla Hassan')).getByRole('button', { name: 'Activate' }));
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/staff/stf-3').body).toEqual({ active: true });
    });
  });

  it('says why a change was refused, and offers 2-step off only where the API allows it', async () => {
    const { api, user } = await renderApp('/staff', {
      routes: routes({
        'GET /api/staff/staff': {
          items: [
            STAFF[0],
            staffRow({ id: 'stf-2', totpRequired: true }),
            staffRow({
              id: 'stf-5',
              name: 'Demo Entry',
              email: 'entry@vamar.test',
              totpRequired: true,
              totpOptional: true,
            }),
          ],
        },
        'PATCH /api/staff/staff/:id': apiError(409, 'conflict', 'You cannot do that'),
        'POST /api/staff/staff/:id/reset-totp': () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    });
    await screen.findByText('omar@vamar.ae');
    const omar = rowOf('Omar Saeed');
    // Outside the demo trial the API refuses switching it off: the box is locked with the reason.
    expect(within(omar).getByRole('checkbox')).toHaveProperty('disabled', true);
    expect(
      within(omar).getByText(
        '2-step login can be switched off only for the demo accounts during the trial.',
      ),
    ).toBeTruthy();
    expect(within(rowOf('Demo Entry')).getByRole('checkbox')).toHaveProperty('disabled', false);

    await user.selectOptions(
      within(omar).getByRole('combobox', { name: 'Role: Omar Saeed' }),
      'admin',
    );
    // Inline errors go through apiErrorText: an English page keeps the API's own words.
    expect(await screen.findByText('You cannot do that')).toBeTruthy();
    expect(api.to('PATCH', '/api/staff/staff/stf-2')).toHaveLength(1);

    // A failed reset keeps the dialog open and says why.
    await user.click(within(omar).getByRole('button', { name: 'Reset authenticator' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(
      await within(dialog).findByText(
        'The server could not be reached. Check your connection and try again.',
      ),
    ).toBeTruthy();
  });

  it('tells an existing e-mail apart from refused details when inviting', async () => {
    let answer = apiError(409, 'conflict', 'Email exists');
    const { user } = await renderApp('/staff', {
      routes: routes({ 'POST /api/staff/staff': () => answer }),
    });
    await screen.findByText('omar@vamar.ae');
    await user.click(screen.getByRole('button', { name: 'Invite staff' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), 'Huda');
    await user.type(within(dialog).getByLabelText(/^Email/), 'omar@vamar.ae');
    const invite = within(dialog).getByRole('button', { name: 'Invite staff' });
    await user.click(invite);
    expect(
      await within(dialog).findByText('A staff account with this email already exists.'),
    ).toBeTruthy();
    answer = apiError(422, 'validation', 'Invalid email');
    await user.click(invite);
    expect(
      await within(dialog).findByText('Check the name and the email address, then try again.'),
    ).toBeTruthy();
    expect(
      within(dialog).queryByText('A staff account with this email already exists.'),
    ).toBeNull();
  });

  it('resets an authenticator after confirmation', async () => {
    const { api, user } = await renderApp('/staff', { routes: routes() });
    await screen.findByText('omar@vamar.ae');
    await user.click(
      within(rowOf('Omar Saeed')).getByRole('button', { name: 'Reset authenticator' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Omar Saeed')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(api.to('POST', '/api/staff/staff/stf-2/reset-totp')).toHaveLength(1);

    await user.click(
      within(rowOf('Layla Hassan')).getByRole('button', { name: 'Reset authenticator' }),
    );
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }),
    );
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(api.to('POST', '/api/staff/staff/stf-3/reset-totp')).toHaveLength(0);
  });

  it('invites a staff member as data entry or admin', async () => {
    const { api, user } = await renderApp('/staff', { routes: routes() });
    await screen.findByText('omar@vamar.ae');
    await user.click(screen.getByRole('button', { name: 'Invite staff' }));
    const dialog = await screen.findByRole('dialog');
    const invite = within(dialog).getByRole('button', { name: 'Invite staff' });
    expect(invite).toHaveProperty('disabled', true);
    await user.type(within(dialog).getByLabelText(/^Name/), ' Huda Karim ');
    await user.type(within(dialog).getByLabelText(/^Email/), 'huda@vamar.ae ');
    const role = within(dialog).getByLabelText(/^Role/);
    // The roles by the names the client uses.
    expect(
      within(role)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Super admin', 'Data entry']);
    await user.selectOptions(role, 'admin');
    await user.click(invite);
    expect(
      await screen.findByText(
        'Invited. Create the same email in Firebase Authentication with a temporary password and share it securely.',
      ),
    ).toBeTruthy();
    expect(api.last('POST', '/api/staff/staff').body).toEqual({
      email: 'huda@vamar.ae',
      name: 'Huda Karim',
      role: 'admin',
    });
  });

  it('shows Arabic role names, the empty list and the error state', async () => {
    await renderApp('/staff', { lang: 'ar', routes: routes() });
    await screen.findByText('omar@vamar.ae');
    expect(within(rowOf('Omar Saeed')).getByRole('option', { name: 'مدخل بيانات' })).toBeTruthy();
    expect(within(rowOf('Omar Saeed')).getByRole('option', { name: 'المشرف العام' })).toBeTruthy();
    cleanup();
    await renderApp('/staff', {
      routes: routes({ 'GET /api/staff/staff': { items: [STAFF[3]] } }),
    });
    expect(await screen.findByText('Nothing here yet.')).toBeTruthy();
    cleanup();
    await renderApp('/staff', { routes: routes({ 'GET /api/staff/staff': apiError(500, 'x') }) });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

describe('roleLabel', () => {
  it('names the roles as the client does, in both languages', () => {
    expect(roleLabel('admin', 'en')).toBe('Super admin');
    expect(roleLabel('admin', 'ar')).toBe('المشرف العام');
    expect(roleLabel('editor', 'en')).toBe('Data entry');
    expect(roleLabel('editor', 'ar')).toBe('مدخل بيانات');
    expect(roleLabel('viewer', 'en')).toBe('Viewer');
    expect(roleLabel('viewer', 'ar')).toBe('مشاهد');
  });
});
