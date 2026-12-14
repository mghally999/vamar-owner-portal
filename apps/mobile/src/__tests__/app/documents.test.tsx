import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import DocumentsScreen from '../../../app/documents';
import { attachmentUrl } from '@/lib/attachments';
import { setAccessToken } from '@/lib/api';
import { ltr } from '@/lib/bidi';
import type { DocumentItem } from '@/lib/types';
import { mockApi, sent } from '@/test/api';
import { fileSystem, sharing } from '@/test/native';
import { pullToRefresh, renderApp } from '@/test/render';

function doc(over: Partial<DocumentItem>): DocumentItem {
  return {
    id: 'att-1',
    fileName: 'file.pdf',
    mime: 'application/pdf',
    sizeBytes: 1000,
    createdAt: '2026-11-01T08:00:00Z',
    docKind: null,
    source: 'profile',
    unitId: null,
    unitNo: null,
    buildingNameAr: null,
    buildingNameEn: null,
    label: null,
    ...over,
  };
}

const unitFields = {
  unitId: 'unit-1',
  unitNo: '1204',
  buildingNameAr: 'برج الواحة',
  buildingNameEn: 'Oasis Tower',
};

const items: DocumentItem[] = [
  doc({
    id: 'chq-copy',
    source: 'cheque',
    fileName: 'cheque-000123.pdf',
    docKind: 'cheque_copy',
    label: '000123',
    ...unitFields,
  }),
  doc({ id: 'deed', source: 'unit', fileName: 'deed.pdf', docKind: 'title_deed', ...unitFields }),
  doc({
    id: 'eid',
    source: 'profile',
    fileName: 'emirates-id.jpg',
    mime: 'image/jpeg',
    docKind: 'emirates_id',
    createdAt: '2026-10-20T21:00:00Z',
  }),
  doc({
    id: 'lease',
    source: 'contract',
    fileName: 'lease 2026.pdf',
    docKind: 'tenancy_contract',
    // As the API sends it: the contract's dates, written out by the app.
    label: '2026-01-01 – 2026-12-31',
    ...unitFields,
  }),
  doc({ id: 'misc', source: 'profile', fileName: 'note.pdf', docKind: null }),
];

beforeEach(() => {
  setAccessToken('access-1');
});

describe('My documents', () => {
  it('lists the files grouped by where they belong, with kind, unit and date', async () => {
    mockApi({ 'GET /api/owner/documents': { body: { items } } });
    await renderApp(<DocumentsScreen />, { signedIn: false });
    expect(await screen.findByText('emirates-id.jpg')).toBeTruthy();
    expect(sent('GET /api/owner/documents')).toHaveLength(1);
    const groups = screen.getAllByTestId(/^documents-/).map((g) => g.props.testID as string);
    expect(groups).toEqual([
      'documents-profile',
      'documents-contract',
      'documents-cheque',
      'documents-unit',
    ]);
    const profile = within(screen.getByTestId('documents-profile'));
    expect(profile.getByText('My profile')).toBeTruthy();
    // A Dubai day: 21:00 UTC on 20 Oct is the 21st in Dubai.
    expect(profile.getByText('Emirates ID · 21 Oct 2026')).toBeTruthy();
    // A file of no particular kind is a "File".
    expect(profile.getByText('File · 1 Nov 2026')).toBeTruthy();
    const cheques = within(screen.getByTestId('documents-cheque'));
    expect(cheques.getByText('Cheques')).toBeTruthy();
    expect(cheques.getByText('Cheque copy · Oasis Tower 1204 · 000123 · 1 Nov 2026')).toBeTruthy();
    expect(
      within(screen.getByTestId('documents-unit')).getByText(
        'Title deed · Oasis Tower 1204 · 1 Nov 2026',
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('documents-contract')).getByText(
        'Tenancy contract · Oasis Tower 1204 · 1 Jan 2026 – 31 Dec 2026 · 1 Nov 2026',
      ),
    ).toBeTruthy();
  });

  it('opens a tapped file with the session and hands it to the share sheet', async () => {
    mockApi({ 'GET /api/owner/documents': { body: { items } } });
    await renderApp(<DocumentsScreen />, { signedIn: false });
    await fireEvent.press(await screen.findByRole('button', { name: 'Open lease 2026.pdf' }));
    await waitFor(() => {
      expect(sharing.shareAsync).toHaveBeenCalledTimes(1);
    });
    expect(fileSystem.downloadAsync).toHaveBeenCalledWith(
      attachmentUrl('lease'),
      'file:///cache/lease-lease-2026.pdf',
      { headers: { authorization: 'Bearer access-1' } },
    );
    expect(sharing.shareAsync).toHaveBeenCalledWith(
      'file:///cache/lease-lease-2026.pdf',
      expect.objectContaining({ mimeType: 'application/pdf' }),
    );
  });

  it('downloads a file with its own button, and says when it could not', async () => {
    mockApi({ 'GET /api/owner/documents': { body: { items } } });
    await renderApp(<DocumentsScreen />, { signedIn: false });
    await fireEvent.press(await screen.findByRole('button', { name: 'Download deed.pdf' }));
    await waitFor(() => {
      expect(fileSystem.downloadAsync).toHaveBeenCalledWith(
        attachmentUrl('deed'),
        'file:///cache/deed-deed.pdf',
        { headers: { authorization: 'Bearer access-1' } },
      );
    });
    await waitFor(() => {
      expect(sharing.shareAsync).toHaveBeenCalledTimes(1);
    });
    fileSystem.downloadAsync.mockImplementationOnce((_u, uri) =>
      Promise.resolve({ uri, status: 404, headers: {}, mimeType: null }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Download emirates-id.jpg' }));
    expect(await screen.findByText('The file could not be downloaded. Try again.')).toBeTruthy();
    expect(sharing.shareAsync).toHaveBeenCalledTimes(1);
  });

  it('labels the groups and kinds in Arabic, with the unit number kept left to right', async () => {
    mockApi({ 'GET /api/owner/documents': { body: { items } } });
    await renderApp(<DocumentsScreen />, { signedIn: false, lang: 'ar' });
    expect(await screen.findByText('ملفي الشخصي')).toBeTruthy();
    expect(screen.getByText('العقود')).toBeTruthy();
    expect(screen.getByText('الشيكات')).toBeTruthy();
    expect(screen.getByText('الوحدات')).toBeTruthy();
    expect(
      screen.getByText(`سند الملكية · برج الواحة ${ltr('1204')} · 1 نوفمبر 2026`),
    ).toBeTruthy();
    expect(
      screen.getByText(
        `عقد الإيجار · برج الواحة ${ltr('1204')} · 1 يناير 2026 – 31 ديسمبر 2026 · 1 نوفمبر 2026`,
      ),
    ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^تنزيل / })).toHaveLength(5);
  });

  it('says when there are no files yet', async () => {
    mockApi({ 'GET /api/owner/documents': { body: { items: [] } } });
    await renderApp(<DocumentsScreen />, { signedIn: false });
    expect(await screen.findByText('No files yet.')).toBeTruthy();
  });

  it('shows placeholders, then an error with a retry, then refreshes on a pull', async () => {
    mockApi({ 'GET /api/owner/documents': { status: 500, body: {} } });
    await renderApp(<DocumentsScreen />, { signedIn: false });
    mockApi({ 'GET /api/owner/documents': { body: { items: [items[1]!] } } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('deed.pdf')).toBeTruthy();
    mockApi({ 'GET /api/owner/documents': { body: { items } } });
    await pullToRefresh();
    expect(await screen.findByText('emirates-id.jpg')).toBeTruthy();
  });
});
