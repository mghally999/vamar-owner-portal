// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LangProvider } from '@/lib/i18n';
import { apiError, mockApi, stubNewTab, type ApiCall } from '@/test/api';
import { attachment } from '@/test/fixtures-v2';
import { testQueryClient } from '@/test/render';
import { FileList } from './file-list';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function renderList(props: Partial<Parameters<typeof FileList>[0]> = {}) {
  localStorage.setItem('vamar.lang', 'en');
  render(
    <LangProvider>
      <QueryClientProvider client={testQueryClient()}>
        <FileList
          entityType="work_order"
          entityId="wo-1"
          files={[]}
          canEdit
          uploadLabel="Upload photo"
          emptyLabel="No photos yet."
          {...props}
        />
      </QueryClientProvider>
    </LangProvider>,
  );
  return userEvent.setup();
}

const pdf = () =>
  new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'before.pdf', { type: 'application/pdf' });

describe('FileList', () => {
  it('shows the empty line, uploads through the button and lists images and PDFs with their size', async () => {
    const api = mockApi({ 'POST /api/staff/attachments': attachment({ id: 'att-9' }) });
    const user = renderList();
    expect(screen.getByText('No photos yet.')).toBeTruthy();
    const input = screen.getByLabelText<HTMLInputElement>('Upload photo');
    const click = vi.spyOn(input, 'click');
    await user.click(screen.getByRole('button', { name: 'Upload photo' }));
    expect(click).toHaveBeenCalled();
    await user.upload(input, pdf());
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/attachments')).toHaveLength(1);
    });
    const form = api.last('POST', '/api/staff/attachments').body as FormData;
    expect(form.get('entityType')).toBe('work_order');
    expect(form.get('entityId')).toBe('wo-1');
    // The input is cleared so the same file can be chosen again.
    expect(input.value).toBe('');

    cleanup();
    renderList({
      canEdit: false,
      files: [
        attachment({ id: 'att-1', fileName: 'after.jpg', mime: 'image/jpeg', sizeBytes: 200 }),
        attachment({ id: 'att-2', fileName: '', mime: 'application/pdf', sizeBytes: 50_000 }),
      ],
    });
    // A file without a name shows its id; sizes round to whole KB, never below 1.
    expect(screen.getByRole('button', { name: 'att-2' })).toBeTruthy();
    expect(screen.getByText(/^1 KB/)).toBeTruthy();
    expect(screen.getByText(/^49 KB/)).toBeTruthy();
    // The size is isolated, so in Arabic its number does not run into the date's day.
    expect(screen.getByText('49 KB').tagName).toBe('BDI');
    expect(screen.queryByRole('button', { name: /Delete file/ })).toBeNull();
    expect(screen.queryByLabelText('Upload photo')).toBeNull();
  });

  it('opens a file with the sign-in token in a tab opened during the click', async () => {
    const api = mockApi({
      'GET /api/staff/attachments/:id': () =>
        new Response(new Blob(['jpg'], { type: 'application/octet-stream' })),
    });
    URL.createObjectURL = vi.fn(() => 'blob:after');
    URL.revokeObjectURL = vi.fn();
    const { tab, open } = stubNewTab();
    const { setAccessToken } = await import('@/lib/api');
    setAccessToken('access-7');
    const user = renderList({
      canEdit: false,
      files: [attachment({ id: 'att-1', fileName: 'after.jpg', mime: 'image/jpeg' })],
    });
    await user.click(screen.getByRole('button', { name: 'after.jpg' }));
    // Opened at once, inside the click, so the browser does not block it as a pop-up.
    expect(open).toHaveBeenCalledWith('', '_blank');
    await vi.waitFor(() => {
      expect(tab.location.href).toBe('blob:after');
    });
    expect(api.last('GET', '/api/staff/attachments/att-1').headers.get('authorization')).toBe(
      'Bearer access-7',
    );
    // The file keeps its name and its type from the list, not the stream's generic one.
    const file = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0] as File;
    expect(file.name).toBe('after.jpg');
    expect(file.type).toBe('image/jpeg');
    setAccessToken(null);
  });

  it('closes the blank tab and says why when the file cannot be opened', async () => {
    mockApi({ 'GET /api/staff/attachments/:id': apiError(404, 'not_found', 'Attachment') });
    const { tab } = stubNewTab();
    const user = renderList({
      canEdit: false,
      files: [attachment({ id: 'att-1', fileName: 'after.jpg' })],
    });
    await user.click(screen.getByRole('button', { name: 'after.jpg' }));
    expect(
      await screen.findByText(
        'The file could not be opened. This record no longer exists. Refresh the page.',
      ),
    ).toBeTruthy();
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.href).toBe('');
  });

  it('deletes a file and shows why an upload was refused', async () => {
    const api = mockApi({
      'DELETE /api/staff/attachments/:id': { ok: true },
      'POST /api/staff/attachments': apiError(422, 'validation', 'Only images and PDF files'),
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const user = renderList({ files: [attachment({ id: 'att-1', fileName: 'after.jpg' })] });
    // Deleting asks first; a "no" keeps the file.
    await user.click(screen.getByRole('button', { name: 'Delete file after.jpg' }));
    expect(confirm).toHaveBeenCalledWith('Delete the file after.jpg? This cannot be undone.');
    expect(api.to('DELETE', '/api/staff/attachments/att-1')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Delete file after.jpg' }));
    await vi.waitFor(() => {
      expect(api.to('DELETE', '/api/staff/attachments/att-1')).toHaveLength(1);
    });
    await user.upload(screen.getByLabelText('Upload photo'), pdf());
    expect(await screen.findByText('Only images and PDF files')).toBeTruthy();
  });

  it('shows the generic message when the upload fails without an answer, and why a delete failed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const api = mockApi({
      'POST /api/staff/attachments': () => {
        throw new TypeError('Failed to fetch');
      },
      'DELETE /api/staff/attachments/:id': apiError(404, 'not_found', 'Attachment not found'),
    });
    const user = renderList({ files: [attachment({ id: 'att-1', fileName: 'after.jpg' })] });
    await user.upload(screen.getByLabelText('Upload photo'), pdf());
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Delete file after.jpg' }));
    await vi.waitFor(() => {
      expect(api.to('DELETE', '/api/staff/attachments/att-1')).toHaveLength(1);
    });
    // The list stays as it was, with the reason under it (the API's words on an English page).
    expect(screen.getByRole('button', { name: 'after.jpg' })).toBeTruthy();
    expect(await screen.findByText('Attachment not found')).toBeTruthy();
  });

  it('takes PDF and images, several at once, and keeps each file kind-free without a picker', async () => {
    const api = mockApi({ 'POST /api/staff/attachments': attachment({ id: 'att-9' }) });
    const user = renderList();
    const input = screen.getByLabelText<HTMLInputElement>('Upload photo');
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe(
      'application/pdf,image/png,image/jpeg,image/webp,image/heic,.pdf,.png,.jpg,.jpeg,.webp,.heic',
    );
    // No document kinds on this list: no picker, and none sent.
    expect(screen.queryByRole('combobox', { name: 'Document type' })).toBeNull();
    await user.upload(input, [pdf(), new File(['x'], 'after.heic', { type: 'image/heic' })]);
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/attachments')).toHaveLength(2);
    });
    const forms = api.to('POST', '/api/staff/attachments').map((c) => c.body as FormData);
    expect(forms.map((f) => (f.get('file') as File).name)).toEqual(['before.pdf', 'after.heic']);
    expect(forms.every((f) => f.get('docKind') === null)).toBe(true);
  });
});

describe('FileList with document kinds', () => {
  const owned = (extra: Partial<Parameters<typeof FileList>[0]> = {}) =>
    renderList({
      entityType: 'owner',
      entityId: 'own-1',
      kinds: true,
      uploadLabel: 'Upload files',
      emptyLabel: 'No documents yet.',
      ...extra,
    });

  it('uploads several files with the chosen kind, one request each, and says which failed', async () => {
    let n = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const api = mockApi({
      'POST /api/staff/attachments': async (c: ApiCall) => {
        n += 1;
        if (n === 1) await gate;
        const file = (c.body as FormData).get('file') as File;
        return file.name === 'bad.pdf'
          ? apiError(422, 'validation', 'Only images and PDF files')
          : attachment({ id: `att-${String(n)}`, fileName: file.name });
      },
    });
    const user = owned();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Document type' }), 'passport');
    const files = ['p1.pdf', 'bad.pdf', 'p3.jpg'].map(
      (name) =>
        new File(['x'], name, { type: name.endsWith('.jpg') ? 'image/jpeg' : 'application/pdf' }),
    );
    await user.upload(screen.getByLabelText('Upload files'), files);
    // While the first is on its way, the others wait their turn and the count shows.
    expect(await screen.findByText('Uploading 0 of 3…')).toBeTruthy();
    expect(screen.getByText('Uploading…')).toBeTruthy();
    expect(screen.getAllByText('Waiting')).toHaveLength(2);
    release();
    await vi.waitFor(() => {
      expect(api.to('POST', '/api/staff/attachments')).toHaveLength(3);
    });
    for (const call of api.to('POST', '/api/staff/attachments')) {
      const form = call.body as FormData;
      expect(form.get('entityType')).toBe('owner');
      expect(form.get('entityId')).toBe('own-1');
      expect(form.get('docKind')).toBe('passport');
    }
    // Only the refused file stays listed, with the reason.
    expect(await screen.findByText('Only images and PDF files')).toBeTruthy();
    expect(screen.getByText('bad.pdf')).toBeTruthy();
    expect(screen.queryByText('p1.pdf')).toBeNull();
    expect(screen.queryByText(/Uploading/)).toBeNull();
  });

  it('shows each kind, changes it and clears it', async () => {
    const api = mockApi({
      'PATCH /api/staff/attachments/:id': (c: ApiCall) =>
        attachment({ id: 'att-1', ...(c.body as object) }),
    });
    const user = owned({
      files: [
        attachment({
          id: 'att-1',
          fileName: 'eid.pdf',
          mime: 'application/pdf',
          docKind: 'emirates_id',
        }),
        attachment({ id: 'att-2', fileName: 'deed.jpg', docKind: null }),
      ],
    });
    const eid = screen.getByRole('combobox', { name: 'Document type of eid.pdf' });
    expect(eid).toHaveProperty('value', 'emirates_id');
    expect(screen.getByRole('combobox', { name: 'Document type of deed.jpg' })).toHaveProperty(
      'value',
      '',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Document type of deed.jpg' }),
      'title_deed',
    );
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/attachments/att-2').body).toEqual({
        docKind: 'title_deed',
      });
    });
    await user.selectOptions(eid, '');
    await vi.waitFor(() => {
      expect(api.last('PATCH', '/api/staff/attachments/att-1').body).toEqual({ docKind: null });
    });
  });

  it('shows the kind as a label to viewers, in Arabic too, and says why a change failed', async () => {
    mockApi({});
    owned({
      canEdit: false,
      files: [attachment({ id: 'att-1', fileName: 'eid.pdf', docKind: 'emirates_id' })],
    });
    expect(screen.getByText('Emirates ID')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    cleanup();
    localStorage.setItem('vamar.lang', 'ar');
    render(
      <LangProvider>
        <QueryClientProvider client={testQueryClient()}>
          <FileList
            entityType="tenant"
            entityId="ten-1"
            files={[attachment({ id: 'att-1', fileName: 'p.pdf', docKind: 'passport' })]}
            canEdit={false}
            kinds
            uploadLabel="رفع"
            emptyLabel="لا شيء"
          />
        </QueryClientProvider>
      </LangProvider>,
    );
    expect(screen.getByText('جواز السفر')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'تنزيل p.pdf' })).toBeTruthy();

    cleanup();
    mockApi({ 'PATCH /api/staff/attachments/:id': apiError(404, 'not_found', 'Attachment') });
    const user = owned({ files: [attachment({ id: 'att-1', fileName: 'eid.pdf' })] });
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Document type of eid.pdf' }),
      'visa',
    );
    expect(
      await screen.findByText(
        'The document type could not be changed. This record no longer exists. Refresh the page.',
      ),
    ).toBeTruthy();
  });

  it('downloads a file with the sign-in token under its own name, without a new tab', async () => {
    const api = mockApi({
      'GET /api/staff/attachments/:id': () =>
        new Response(new Blob(['%PDF'], { type: 'application/octet-stream' })),
    });
    URL.createObjectURL = vi.fn(() => 'blob:eid');
    URL.revokeObjectURL = vi.fn();
    const open = vi.spyOn(window, 'open');
    let saved: { href: string; download: string } | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved = { href: this.href, download: this.download };
    });
    const { setAccessToken } = await import('@/lib/api');
    setAccessToken('access-9');
    const user = owned({
      canEdit: false,
      files: [attachment({ id: 'att-1', fileName: 'Emirates ID.pdf', mime: 'application/pdf' })],
    });
    const row = screen.getByRole('button', { name: 'Emirates ID.pdf' }).closest('li');
    if (!row) throw new Error('no row');
    await user.click(within(row).getByRole('button', { name: 'Download Emirates ID.pdf' }));
    await vi.waitFor(() => {
      expect(saved).toEqual({ href: 'blob:eid', download: 'Emirates ID.pdf' });
    });
    expect(open).not.toHaveBeenCalled();
    expect(api.last('GET', '/api/staff/attachments/att-1').headers.get('authorization')).toBe(
      'Bearer access-9',
    );
    const file = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0] as File;
    expect(file.type).toBe('application/pdf');
    setAccessToken(null);
  });

  it('says why a download failed', async () => {
    mockApi({ 'GET /api/staff/attachments/:id': apiError(404, 'not_found', 'Attachment') });
    const user = owned({ files: [attachment({ id: 'att-1', fileName: 'eid.pdf' })] });
    await user.click(screen.getByRole('button', { name: 'Download eid.pdf' }));
    expect(
      await screen.findByText(
        'The file could not be downloaded. This record no longer exists. Refresh the page.',
      ),
    ).toBeTruthy();
  });
});
