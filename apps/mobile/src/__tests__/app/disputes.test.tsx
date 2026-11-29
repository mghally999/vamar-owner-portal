import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import DisputesScreen from '../../../app/(tabs)/disputes';
import { mockApi, sent } from '@/test/api';
import { dispute } from '@/test/fixtures';
import { pullToRefresh, renderApp } from '@/test/render';
import { router } from '@/test/router';
import { ltr } from '@/lib/bidi';

const items = [
  dispute({ chequeNos: ['000123', '000124'] }),
  dispute({
    id: 'dsp-2',
    caseNo: 'RDC-2026-0050',
    type: 'eviction',
    status: 'open',
    tenantName: null,
    nextHearingDate: null,
    amountClaimedFils: null,
    unitNo: '702',
  }),
];

beforeEach(() => {
  mockApi({ 'GET /api/owner/disputes': { body: { items, nextCursor: null } } });
});

describe('Disputes', () => {
  it('lists the disputes with type, status, unit, tenant, hearing and amount', async () => {
    await renderApp(<DisputesScreen />);
    expect(await screen.findByText('Rent arrears')).toBeTruthy();
    expect(screen.getByText('Hearing scheduled')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 1204 · Ahmed Rahman')).toBeTruthy();
    expect(screen.getByText('Case RDC-2026-0042 · Cheque 000123, 000124')).toBeTruthy();
    expect(screen.getByText('Next hearing 12 Nov 2026')).toBeTruthy();
    expect(screen.getByText('AED 45,000')).toBeTruthy();
    // The API sends the owner's share of the claim, and the label says so.
    expect(screen.getByText('Your share of the claim')).toBeTruthy();

    expect(screen.getByText('Eviction')).toBeTruthy();
    expect(screen.getByText('Open')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 702')).toBeTruthy();
    expect(screen.getAllByText(/^Next hearing/)).toHaveLength(1);
  });

  it('uses Arabic labels in Arabic', async () => {
    await renderApp(<DisputesScreen />, { lang: 'ar' });
    expect(await screen.findByText('متأخرات إيجار')).toBeTruthy();
    // Unit, case and cheque numbers keep their place inside the Arabic line.
    expect(screen.getByText(`برج الواحة ${ltr('1204')} · ${ltr('Ahmed Rahman')}`)).toBeTruthy();
    expect(
      screen.getByText(`القضية ${ltr('RDC-2026-0042')} · شيك ${ltr('000123')}، ${ltr('000124')}`),
    ).toBeTruthy();
  });

  it('opens a dispute', async () => {
    await renderApp(<DisputesScreen />);
    await fireEvent.press(await screen.findByText('Eviction'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/dispute/[id]',
      params: { id: 'dsp-2' },
    });
  });

  it('says when the next page could not be loaded, keeps the rows and loads it on retry', async () => {
    let failNext = true;
    mockApi({
      'GET /api/owner/disputes': (req) =>
        req.query.get('cursor') === 'p2'
          ? failNext
            ? { status: 500, body: {} }
            : { body: { items: [dispute({ id: 'dsp-3', type: 'damages' })], nextCursor: null } }
          : { body: { items, nextCursor: 'p2' } },
    });
    await renderApp(<DisputesScreen />);
    await fireEvent(await screen.findByText('Eviction'), 'endReached');
    expect(await screen.findByText('Could not load more.')).toBeTruthy();
    expect(screen.getByText('Eviction')).toBeTruthy();
    failNext = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Damages')).toBeTruthy();
    expect(screen.queryByText('Could not load more.')).toBeNull();
  });

  it('says so in Arabic when the next page could not be loaded', async () => {
    mockApi({
      'GET /api/owner/disputes': (req) =>
        req.query.get('cursor') === 'p2'
          ? { status: 500, body: {} }
          : { body: { items, nextCursor: 'p2' } },
    });
    await renderApp(<DisputesScreen />, { lang: 'ar' });
    await fireEvent(await screen.findByText('إخلاء'), 'endReached');
    expect(await screen.findByText('تعذّر تحميل المزيد.')).toBeTruthy();
  });

  it('loads more as the owner scrolls and reloads when pulled', async () => {
    mockApi({
      'GET /api/owner/disputes': (req) =>
        req.query.get('cursor') === 'p2'
          ? { body: { items: [dispute({ id: 'dsp-3', type: 'damages' })], nextCursor: null } }
          : { body: { items, nextCursor: 'p2' } },
    });
    await renderApp(<DisputesScreen />);
    await fireEvent(await screen.findByText('Eviction'), 'endReached');
    expect(await screen.findByText('Damages')).toBeTruthy();
    // Nothing more to load.
    await fireEvent(screen.getByText('Damages'), 'endReached');
    expect(sent('GET /api/owner/disputes')).toHaveLength(2);
    await pullToRefresh();
    await waitFor(() => {
      expect(sent('GET /api/owner/disputes').length).toBeGreaterThan(2);
    });
  });

  it('says when there are no disputes', async () => {
    mockApi({ 'GET /api/owner/disputes': { body: { items: [], nextCursor: null } } });
    await renderApp(<DisputesScreen />);
    expect(await screen.findByText('No disputes on your units.')).toBeTruthy();
  });

  it('shows placeholders while loading', async () => {
    mockApi({ 'GET /api/owner/disputes': () => new Promise(() => undefined) });
    await renderApp(<DisputesScreen />);
    await waitFor(() => {
      expect(sent('GET /api/owner/disputes')).toHaveLength(1);
    });
    expect(screen.queryByText('No disputes on your units.')).toBeNull();
    expect(screen.queryByText('Rent arrears')).toBeNull();
  });

  it('shows an error with a retry', async () => {
    mockApi({ 'GET /api/owner/disputes': { status: 500, body: {} } });
    await renderApp(<DisputesScreen />);
    mockApi({ 'GET /api/owner/disputes': { body: { items, nextCursor: null } } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Rent arrears')).toBeTruthy();
  });
});
