import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import ChequeDetailScreen from '../../../app/cheque/[id]';
import DisputeDetailScreen from '../../../app/dispute/[id]';
import UnitDetailScreen from '../../../app/unit/[id]';
import { setAccessToken } from '@/lib/api';
import { attachmentUrl } from '@/lib/attachments';
import { mockApi, sent } from '@/test/api';
import { fileSystem, sharing } from '@/test/native';
import { chequeDetail, disputeDetail, timelineEntry, unitDetail } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import { routeState, router } from '@/test/router';
import { ltr } from '@/lib/bidi';

beforeEach(() => {
  setAccessToken(null);
});

describe('Cheque detail', () => {
  beforeEach(() => {
    routeState.params = { id: 'chq-1' };
  });

  it('shows the amount, status, details and timeline of the cheque in the link', async () => {
    mockApi({ 'GET /api/owner/cheques/chq-1': { body: chequeDetail() } });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('AED 25,000')).toBeTruthy();
    expect(sent('GET /api/owner/cheques/chq-1')).toHaveLength(1);
    expect(screen.getByText('Cheque')).toBeTruthy();
    // The due date, and the deposit on that day in the timeline.
    expect(screen.getAllByText('5 Oct 2026')).toHaveLength(2);
    expect(screen.getByText('000123')).toBeTruthy();
    expect(screen.getByText('Emirates NBD')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 1204')).toBeTruthy();
    expect(screen.getByText('Ahmed Rahman')).toBeTruthy();
    expect(screen.getByText('Timeline')).toBeTruthy();
    // Current status, then each step of the timeline.
    expect(screen.getAllByText('Upcoming')).toHaveLength(2);
    expect(screen.getByText('Deposited')).toBeTruthy();
    expect(screen.getByText('1 Sep 2026')).toBeTruthy();
    expect(screen.queryByText('Cheque image')).toBeNull();
  });

  it('shows the owner share, the bounce reason, missing fields and the cheque image', async () => {
    setAccessToken('access-1');
    mockApi({
      'GET /api/owner/cheques/chq-1': {
        body: chequeDetail({
          shared: true,
          shareBp: 5_000,
          status: 'bounced',
          bounceReason: 'Insufficient funds',
          chequeNo: null,
          bankName: null,
          hasImage: true,
        }),
      },
    });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Your share (50%)')).toBeTruthy();
    expect(screen.getByText('Reason: Insufficient funds')).toBeTruthy();
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText('Cheque image')).toBeTruthy();
    const image = screen.getByLabelText('Cheque image');
    expect(JSON.stringify(image.props)).toContain('/api/owner/cheques/chq-1/image');
    expect(JSON.stringify(image.props)).toContain('Bearer access-1');
  });

  it('shows placeholders while loading', async () => {
    mockApi({ 'GET /api/owner/cheques/chq-1': () => new Promise(() => undefined) });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Timeline')).toBeTruthy();
    expect(screen.queryByText('AED 25,000')).toBeNull();
  });

  it('shows an error with a retry', async () => {
    mockApi({ 'GET /api/owner/cheques/chq-1': { status: 500, body: {} } });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    mockApi({ 'GET /api/owner/cheques/chq-1': { body: chequeDetail() } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('AED 25,000')).toBeTruthy();
  });

  it('opens its unit, and links a replaced cheque and its replacement both ways', async () => {
    mockApi({
      'GET /api/owner/cheques/chq-1': {
        body: chequeDetail({ status: 'replaced', replacedByChequeId: 'chq-2' }),
      },
    });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    await fireEvent.press(await screen.findByText('Oasis Tower 1204'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/unit/[id]',
      params: { id: 'unit-1' },
    });
    // Each link (the unit, the replacement) carries a chevron, as other links in the app do.
    expect(screen.getAllByTestId('link-chevron')).toHaveLength(2);
    expect(screen.queryByText('Replaces an earlier cheque')).toBeNull();
    await fireEvent.press(screen.getByText('Replaced by a new cheque'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/cheque/[id]',
      params: { id: 'chq-2' },
    });
    mockApi({
      'GET /api/owner/cheques/chq-1': { body: chequeDetail({ replacesChequeId: 'chq-0' }) },
    });
    await renderApp(<ChequeDetailScreen />, { signedIn: false, lang: 'ar' });
    await fireEvent.press(await screen.findByText('يحل محل شيك سابق'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/cheque/[id]',
      params: { id: 'chq-0' },
    });
  });

  it('shows a sold unit without a link on a past cheque of its seller', async () => {
    mockApi({ 'GET /api/owner/cheques/chq-1': { body: chequeDetail({ unitOpen: false }) } });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    await fireEvent.press(await screen.findByText('Oasis Tower 1204'));
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.queryByTestId('link-chevron')).toBeNull();
  });

  it('says when the cheque has no timeline yet, instead of an empty box', async () => {
    mockApi({ 'GET /api/owner/cheques/chq-1': { body: chequeDetail({ timeline: [] }) } });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('No changes to this cheque yet.')).toBeTruthy();
    expect(screen.getByText('Timeline')).toBeTruthy();
  });

  it('shows the lease the cheque pays for: tenant, start and end dates', async () => {
    mockApi({
      'GET /api/owner/cheques/chq-1': {
        body: chequeDetail({ contractStartDate: '2026-01-01', contractEndDate: '2026-12-31' }),
      },
    });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    const contract = within(await screen.findByTestId('cheque-contract'));
    expect(contract.getByText('Lease contract')).toBeTruthy();
    expect(contract.getByText('Tenant')).toBeTruthy();
    expect(contract.getByText('Ahmed Rahman')).toBeTruthy();
    expect(contract.getByText('Start date')).toBeTruthy();
    expect(contract.getByText('1 Jan 2026')).toBeTruthy();
    expect(contract.getByText('End date')).toBeTruthy();
    expect(contract.getByText('31 Dec 2026')).toBeTruthy();
  });

  it('shows the tenant alone from an API without the contract dates, in Arabic too', async () => {
    mockApi({
      'GET /api/owner/cheques/chq-1': { body: chequeDetail({ tenantName: 'Lina Haddad' }) },
    });
    await renderApp(<ChequeDetailScreen />, { signedIn: false, lang: 'ar' });
    const contract = within(await screen.findByTestId('cheque-contract'));
    expect(contract.getByText('عقد الإيجار')).toBeTruthy();
    expect(contract.getByText(ltr('Lina Haddad'))).toBeTruthy();
    expect(contract.queryByText('تاريخ البداية')).toBeNull();
    expect(screen.queryByTestId('cheque-files')).toBeNull();
  });

  it('shows the cheque files: photos to look at, PDFs to open, each one to download', async () => {
    setAccessToken('access-1');
    mockApi({
      'GET /api/owner/cheques/chq-1': {
        body: chequeDetail({
          hasImage: true,
          files: [
            {
              id: 'att-5',
              fileName: 'cheque-back.jpg',
              mime: 'image/jpeg',
              sizeBytes: 2000,
              createdAt: '2026-10-05T08:00:00Z',
            },
            {
              id: 'att-6',
              fileName: 'bank-letter.pdf',
              mime: 'application/pdf',
              sizeBytes: 3000,
              createdAt: '2026-10-06T08:00:00Z',
            },
          ],
        }),
      },
    });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    const files = within(await screen.findByTestId('cheque-files'));
    expect(files.getByText('Files')).toBeTruthy();
    // The photo is shown with the session, and opens full screen.
    const photo = files.getByRole('imagebutton', { name: 'cheque-back.jpg' });
    const [image] = photo.queryAll((n) => n.props.source !== undefined);
    expect(JSON.stringify(image?.props.source)).toContain(attachmentUrl('att-5'));
    expect(JSON.stringify(image?.props.source)).toContain('Bearer access-1');
    expect(screen.queryByText('Close')).toBeNull();
    await fireEvent.press(photo);
    expect(screen.getByText('Close')).toBeTruthy();
    // The PDF opens through the share sheet, with its date under it.
    expect(files.getByText('6 Oct 2026')).toBeTruthy();
    await fireEvent.press(files.getByRole('button', { name: 'Open bank-letter.pdf' }));
    await waitFor(() => {
      expect(sharing.shareAsync).toHaveBeenCalledTimes(1);
    });
    expect(fileSystem.downloadAsync).toHaveBeenLastCalledWith(
      attachmentUrl('att-6'),
      'file:///cache/att-6-bank-letter.pdf',
      { headers: { authorization: 'Bearer access-1' } },
    );
    // Every file can be kept: the cheque image, the photo and the PDF.
    const downloads = screen.getAllByRole('button', { name: /^Download/ });
    expect(downloads).toHaveLength(3);
    await fireEvent.press(downloads[0]!);
    await waitFor(() => {
      expect(fileSystem.downloadAsync).toHaveBeenLastCalledWith(
        expect.stringContaining('/api/owner/cheques/chq-1/image'),
        'file:///cache/cheque-chq-1-cheque-000123.jpg',
        { headers: { authorization: 'Bearer access-1' } },
      );
    });
    await fireEvent.press(downloads[1]!);
    await waitFor(() => {
      expect(fileSystem.downloadAsync).toHaveBeenLastCalledWith(
        attachmentUrl('att-5'),
        'file:///cache/att-5-cheque-back.jpg',
        { headers: { authorization: 'Bearer access-1' } },
      );
    });
  });

  it('offers a cheque whose own file is a PDF as a file to open, named .pdf, not as a photo', async () => {
    setAccessToken('access-1');
    mockApi({
      'GET /api/owner/cheques/chq-1': {
        body: chequeDetail({ hasImage: true, imageMime: 'application/pdf', files: [] }),
      },
    });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    const row = await screen.findByTestId('cheque-image-file');
    expect(screen.queryByRole('imagebutton')).toBeNull();
    await fireEvent.press(within(row).getByRole('button', { name: /^Open / }));
    await waitFor(() => {
      expect(fileSystem.downloadAsync).toHaveBeenLastCalledWith(
        expect.stringContaining('/api/owner/cheques/chq-1/image'),
        'file:///cache/cheque-chq-1-cheque-000123.pdf',
        { headers: { authorization: 'Bearer access-1' } },
      );
    });
  });

  it('says a cheque that is gone is no longer available, with no retry (404)', async () => {
    mockApi({ 'GET /api/owner/cheques/chq-1': { status: 404, body: {} } });
    await renderApp(<ChequeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('This is no longer available')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe('a detail screen in the web app', () => {
  it('puts the values at the reading end, as CSS end, not a literal right', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    routeState.params = { id: 'chq-1' };
    mockApi({ 'GET /api/owner/cheques/chq-1': { body: chequeDetail() } });
    await renderApp(<ChequeDetailScreen />, { lang: 'ar', signedIn: false });
    // In Arabic the cheque number is kept in a left-to-right isolate.
    const value = await screen.findByText(ltr('000123'));
    expect(StyleSheet.flatten(value.props.style)).toMatchObject({ textAlign: 'end' });
  });
});

describe('a detail screen whose reload fails', () => {
  it('keeps what it showed instead of an error', async () => {
    routeState.params = { id: 'chq-1' };
    mockApi({ 'GET /api/owner/cheques/chq-1': { body: chequeDetail() } });
    const { client } = await renderApp(<ChequeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('AED 25,000')).toBeTruthy();
    mockApi({ 'GET /api/owner/cheques/chq-1': { status: 500, body: {} } });
    await act(() => client.refetchQueries({ queryKey: ['cheque', 'chq-1'] }));
    expect(client.getQueryState(['cheque', 'chq-1'])?.status).toBe('error');
    // React Query tells the screen on its next tick.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByText('AED 25,000')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe('Unit detail', () => {
  beforeEach(() => {
    routeState.params = { id: 'unit-1' };
    mockApi({
      'GET /api/owner/units/unit-1/timeline': {
        body: {
          items: [
            timelineEntry(),
            timelineEntry({
              kind: 'expense',
              id: 'expense:exp-1',
              at: '2026-09-12T04:00:00.000Z',
              date: '2026-09-12',
              titleAr: 'expense_variable',
              titleEn: 'Lift 2 repair',
              detailAr: 'إصلاح المصعد',
              detailEn: 'GL-2026-0417',
              entityType: 'expense',
              entityId: 'exp-1',
              amountFils: 130_200,
              status: 'posted',
            }),
            timelineEntry({
              kind: 'status',
              id: 'status:ev-1',
              at: '2026-08-01T04:00:00.000Z',
              date: '2026-08-01',
              titleAr: 'status',
              titleEn: 'under_maintenance',
              detailAr: 'Repainting',
              detailEn: 'vacant_ready',
              entityType: 'unit',
              entityId: 'unit-1',
              amountFils: null,
              status: 'under_maintenance',
            }),
          ],
          nextCursor: 'p2',
        },
      },
    });
  });

  it('shows the status badge, the property record and the history with filters and paging', async () => {
    mockApi({
      'GET /api/owner/units/unit-1': {
        body: unitDetail({
          titleDeedNo: 'TD-1-0001',
          makaniNo: '2735894120',
          dewaPremiseNo: '300001001',
          municipalityNo: '1001-1204',
          handoverDate: '2016-06-01',
        }),
      },
    });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Occupied')).toBeTruthy();
    expect(screen.getByText('Property record')).toBeTruthy();
    expect(screen.getByText('TD-1-0001')).toBeTruthy();
    expect(screen.getByText('2735894120')).toBeTruthy();
    expect(screen.getByText('DEWA / SEWA account no.')).toBeTruthy();
    expect(screen.getByText('1 Jun 2016')).toBeTruthy();
    expect(screen.getByText('History')).toBeTruthy();
    expect(await screen.findByText('Cheque cleared · 000123')).toBeTruthy();
    expect(screen.getByText('Variable expense · Lift 2 repair')).toBeTruthy();
    expect(screen.getByText('GL-2026-0417')).toBeTruthy();
    expect(screen.getByText('Status: Under maintenance')).toBeTruthy();
    expect(screen.getByText('Repainting')).toBeTruthy();
    await fireEvent.press(screen.getByText('Variable expense · Lift 2 repair'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/expense/[id]',
      params: { id: 'exp-1' },
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      const calls = sent('GET /api/owner/units/unit-1/timeline');
      expect(calls[calls.length - 1]?.query.get('cursor')).toBe('p2');
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Expenses' }));
    await waitFor(() => {
      const calls = sent('GET /api/owner/units/unit-1/timeline');
      expect(calls[calls.length - 1]?.query.get('kinds')).toBe('expense');
    });
  });

  it('names the type of an opened case in words, in both languages', async () => {
    const opened = (type: string, id: string) =>
      timelineEntry({
        kind: 'dispute',
        id: `dispute:${id}`,
        titleAr: 'dispute_opened',
        titleEn: 'D-2026-0001',
        detailAr: type,
        detailEn: '',
        entityType: 'dispute',
        entityId: id,
        amountFils: null,
        status: 'open',
      });
    mockApi({
      'GET /api/owner/units/unit-1': { body: unitDetail() },
      'GET /api/owner/units/unit-1/timeline': {
        body: {
          items: [opened('rent_arrears', 'dsp-1'), opened('new_kind', 'dsp-2')],
          nextCursor: null,
        },
      },
    });
    const first = await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Rent arrears')).toBeTruthy();
    expect(screen.getAllByText('Case opened · D-2026-0001')).toHaveLength(2);
    expect(screen.queryByText('rent_arrears')).toBeNull();
    expect(screen.queryByText('new_kind')).toBeNull();
    await first.unmount();
    await renderApp(<UnitDetailScreen />, { lang: 'ar', signedIn: false });
    expect(await screen.findByText('متأخرات إيجار')).toBeTruthy();
  });

  it("words a cheque step's bank date and correction in the app language", async () => {
    mockApi({
      'GET /api/owner/units/unit-1': { body: unitDetail() },
      'GET /api/owner/units/unit-1/timeline': {
        body: {
          items: [
            timelineEntry({
              titleAr: 'cheque_deposited',
              detailAr: 'Called the tenant',
              bankDate: '2026-11-10',
              correction: 'entered twice',
            }),
          ],
          nextCursor: null,
        },
      },
    });
    const first = await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Bank date: 10 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Corrected by Vamar: entered twice')).toBeTruthy();
    expect(screen.queryByText(/2026-11-10/)).toBeNull();
    await first.unmount();
    await renderApp(<UnitDetailScreen />, { lang: 'ar', signedIn: false });
    expect(await screen.findByText('تاريخ البنك: 10 نوفمبر 2026')).toBeTruthy();
  });

  it('drops a line break left at the end of a staff note in the history', async () => {
    mockApi({
      'GET /api/owner/units/unit-1': { body: unitDetail() },
      'GET /api/owner/units/unit-1/timeline': {
        body: {
          items: [
            timelineEntry({
              titleAr: 'cheque_bounced',
              detailAr: 'رصيد غير كافٍ\n',
              status: 'bounced',
            }),
          ],
          nextCursor: null,
        },
      },
    });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    // Matched as drawn: a trailing line break would draw an empty line under the reason.
    expect(await screen.findByText('رصيد غير كافٍ', { normalizer: (s: string) => s })).toBeTruthy();
  });

  it('lays the property numbers left to right in Arabic with nothing extra to copy', async () => {
    mockApi({
      'GET /api/owner/units/unit-1': {
        body: unitDetail({ plotNo: '345-0172', makaniNo: '2735894120' }),
      },
      'GET /api/owner/units/unit-1/timeline': { body: { items: [], nextCursor: null } },
    });
    await renderApp(<UnitDetailScreen />, { lang: 'ar', signedIn: false });
    // The plain number, no isolates around it: pasted into a form, it is the number alone.
    const plot = await screen.findByText('345-0172');
    expect(plot.props.children).toBe('345-0172');
    expect(StyleSheet.flatten(plot.props.style)).toMatchObject({ writingDirection: 'ltr' });
    expect(screen.getByText('2735894120')).toBeTruthy();
  });

  it('shows a vacant unit with its manual status, in Arabic too', async () => {
    mockApi({
      'GET /api/owner/units/unit-1': {
        body: unitDetail({ occupied: false, status: 'reserved', tenantName: null }),
      },
      'GET /api/owner/units/unit-1/timeline': { body: { items: [], nextCursor: null } },
    });
    await renderApp(<UnitDetailScreen />, { lang: 'ar', signedIn: false });
    expect(await screen.findByText('محجوزة')).toBeTruthy();
    expect(screen.queryByText('سجل العقار')).toBeNull();
    expect(await screen.findByText('لا يوجد سجل بعد.')).toBeTruthy();
  });

  it('shows a rented unit with its rent, cheques and contracts', async () => {
    mockApi({ 'GET /api/owner/units/unit-1': { body: unitDetail() } });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Oasis Tower 1204')).toBeTruthy();
    // The chip's word: one label for the status in both places.
    expect(screen.getByText('Occupied · Ahmed Rahman')).toBeTruthy();
    expect(screen.getByText('Annual rent')).toBeTruthy();
    expect(screen.getAllByText('AED 120,000').length).toBeGreaterThan(0);
    expect(screen.getByText('31 Mar 2027')).toBeTruthy();

    expect(screen.getAllByText('5 Oct 2026').length).toBeGreaterThan(0);
    expect(screen.getByText('000123 · Emirates NBD')).toBeTruthy();
    expect(screen.getByText('— · ')).toBeTruthy();

    expect(screen.getByText('1 Apr 2026 – 31 Mar 2027 · Active')).toBeTruthy();
    expect(screen.getByText('1 Apr 2025 – 31 Mar 2026 · Expired')).toBeTruthy();
    expect(screen.getByText('Old Tenant LLC')).toBeTruthy();
  });

  it('opens a cheque of the unit', async () => {
    mockApi({ 'GET /api/owner/units/unit-1': { body: unitDetail() } });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    await fireEvent.press(await screen.findByText('000123 · Emirates NBD'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/cheque/[id]', params: { id: 'chq-1' } });
  });

  it('shows a vacant unit, a shared unit and a unit with no cheques', async () => {
    mockApi({
      'GET /api/owner/units/unit-1': {
        body: unitDetail({
          occupied: false,
          tenantName: null,
          vacantSince: '2026-08-01',
          shareBp: 2_500,
          cheques: [],
          contracts: [],
        }),
      },
    });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Vacant since 1 Aug 2026 · Your share 25%')).toBeTruthy();
    expect(screen.queryByText('Annual rent')).toBeNull();
    // The unit has no filters: its own wording, not the Cheques tab's.
    expect(screen.getByText('No cheques for this unit yet.')).toBeTruthy();
    expect(screen.queryByText('No cheques match these filters.')).toBeNull();
    expect(screen.getByText('No contracts on this unit yet.')).toBeTruthy();
  });

  it('asks Vamar about a vacant unit, with the reason and the unit chosen', async () => {
    mockApi({
      'GET /api/owner/units/unit-1': {
        body: unitDetail({ occupied: false, tenantName: null, vacantSince: '2026-08-01' }),
      },
    });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Ask Vamar about this vacant unit' }),
    );
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/contact',
      params: { reason: 'vacant', unitId: 'unit-1' },
    });
  });

  it('offers no vacancy request on a rented unit', async () => {
    mockApi({ 'GET /api/owner/units/unit-1': { body: unitDetail() } });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Oasis Tower 1204')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask Vamar about this vacant unit' })).toBeNull();
  });

  it('labels a unit that was never rented and contracts in Arabic', async () => {
    mockApi({
      'GET /api/owner/units/unit-1': {
        body: unitDetail({
          occupied: false,
          vacantSince: null,
          contracts: [
            { ...unitDetail().contracts[0]!, id: 'c1', status: 'renewed' },
            { ...unitDetail().contracts[0]!, id: 'c2', status: 'archived' as 'draft' },
          ],
        }),
      },
    });
    await renderApp(<UnitDetailScreen />, { lang: 'ar', signedIn: false });
    expect(await screen.findByText('لم تُؤجَّر بعد')).toBeTruthy();
    expect(screen.getByText(/· مُجدَّد$/)).toBeTruthy();
    // An unknown status is shown as it came.
    expect(screen.getByText(/· archived$/)).toBeTruthy();
  });

  it('shows the tenant line even when the tenant name is missing', async () => {
    mockApi({ 'GET /api/owner/units/unit-1': { body: unitDetail({ tenantName: null }) } });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Occupied · ')).toBeTruthy();
  });

  it('shows placeholders while loading and an error with a retry', async () => {
    mockApi({ 'GET /api/owner/units/unit-1': () => new Promise(() => undefined) });
    const first = await renderApp(<UnitDetailScreen />, { signedIn: false });
    expect((await screen.findAllByText('Contracts')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Oasis Tower 1204')).toBeNull();
    await first.unmount();

    mockApi({ 'GET /api/owner/units/unit-1': { status: 500, body: {} } });
    await renderApp(<UnitDetailScreen />, { signedIn: false });
    mockApi({ 'GET /api/owner/units/unit-1': { body: unitDetail() } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Oasis Tower 1204')).toBeTruthy();
  });
});

describe('Dispute detail', () => {
  beforeEach(() => {
    routeState.params = { id: 'dsp-1' };
  });

  it('shows an Arabic note and reason in their own direction in the English app', async () => {
    mockApi({
      'GET /api/owner/disputes/dsp-1': {
        body: disputeDetail({
          updates: [
            { id: 'up-9', note: 'تم تحديد جلسة بتاريخ 4 ديسمبر 2026.', at: '2026-11-11T10:00:00Z' },
          ],
          cheques: [
            {
              id: 'chq-1',
              chequeNo: '000123',
              bankName: 'Mashreq',
              amountFils: 1_375_000,
              dueDate: '2026-10-11',
              status: 'bounced',
              bouncedAt: '2026-10-13T06:00:00Z',
              bounceReason: 'رصيد غير كافٍ',
              contractId: 'ctr-1',
            },
          ],
        }),
      },
    });
    await renderApp(<DisputeDetailScreen />, { signedIn: false });
    const note = await screen.findByText('تم تحديد جلسة بتاريخ 4 ديسمبر 2026.');
    expect(StyleSheet.flatten(note.props.style)).toMatchObject({
      writingDirection: 'rtl',
      textAlign: 'right',
    });
    // Inside an English sentence the reason keeps its own direction (a first-strong isolate).
    expect(screen.getByText('Reason: \u2068رصيد غير كافٍ\u2069')).toBeTruthy();
  });

  it('shows the case, the cheque numbers with bank, amount, dates and reason, and the updates', async () => {
    mockApi({
      'GET /api/owner/disputes/dsp-1': {
        body: disputeDetail({
          chequeNos: ['000123'],
          cheques: [
            {
              id: 'chq-1',
              chequeNo: '000123',
              bankName: 'Emirates NBD',
              amountFils: 2_500_000,
              dueDate: '2026-10-05',
              status: 'bounced',
              bouncedAt: '2026-10-08T06:00:00Z',
              bounceReason: 'Insufficient funds',
              contractId: 'ctr-1',
            },
          ],
        }),
      },
    });
    await renderApp(<DisputeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Case RDC-2026-0042 · Hearing scheduled')).toBeTruthy();
    expect(screen.getByText('Rent arrears')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 1204 · Ahmed Rahman')).toBeTruthy();
    expect(screen.getByText('AED 45,000')).toBeTruthy();
    await fireEvent.press(screen.getByText('Oasis Tower 1204 · Ahmed Rahman'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/unit/[id]',
      params: { id: 'unit-1' },
    });
    expect(screen.getByText('12 Nov 2026')).toBeTruthy();
    expect(screen.getByText('1 Jul 2026')).toBeTruthy();
    expect(screen.getByText('Case filed with the Rental Dispute Centre.')).toBeTruthy();
    expect(screen.getByText('First hearing set for 12 November.')).toBeTruthy();
    expect(screen.getByText('2 Jul 2026')).toBeTruthy();
    expect(screen.getByText('Cheque 000123')).toBeTruthy();
    expect(screen.getByText('Cheques in this case')).toBeTruthy();
    expect(screen.getByText('Cheque no. 000123')).toBeTruthy();
    // A long bank name wraps beside the amount instead of pushing it off the card.
    expect(StyleSheet.flatten(screen.getByText('Bank: Emirates NBD').props.style)).toMatchObject({
      flexShrink: 1,
    });
    expect(StyleSheet.flatten(screen.getByText('AED 25,000').props.style)).toMatchObject({
      flexShrink: 0,
    });
    // Both amounts are the owner's share, and say so.
    expect(screen.getByText('Your share of the claim')).toBeTruthy();
    expect(screen.getByText('Your share')).toBeTruthy();
    expect(screen.getByText('Due date: 5 Oct 2026 · Bounced on: 8 Oct 2026')).toBeTruthy();
    expect(screen.getByText('Reason: Insufficient funds')).toBeTruthy();
    await fireEvent.press(screen.getByText('Cheque no. 000123'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/cheque/[id]',
      params: { id: 'chq-1' },
    });
  });

  it('shows dashes for unknown facts and says when there are no updates', async () => {
    mockApi({
      'GET /api/owner/disputes/dsp-1': {
        body: disputeDetail({
          amountClaimedFils: null,
          nextHearingDate: null,
          tenantName: null,
          updates: [],
        }),
      },
    });
    await renderApp(<DisputeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('No updates yet.')).toBeTruthy();
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText('Oasis Tower 1204')).toBeTruthy();
  });

  it('shows placeholders while loading and an error with a retry', async () => {
    mockApi({ 'GET /api/owner/disputes/dsp-1': () => new Promise(() => undefined) });
    const first = await renderApp(<DisputeDetailScreen />, { signedIn: false });
    expect(await screen.findByText('Updates from Vamar')).toBeTruthy();
    expect(screen.queryByText('Rent arrears')).toBeNull();
    await first.unmount();

    mockApi({ 'GET /api/owner/disputes/dsp-1': { status: 500, body: {} } });
    await renderApp(<DisputeDetailScreen />, { signedIn: false });
    mockApi({ 'GET /api/owner/disputes/dsp-1': { body: disputeDetail() } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Rent arrears')).toBeTruthy();
  });
});
