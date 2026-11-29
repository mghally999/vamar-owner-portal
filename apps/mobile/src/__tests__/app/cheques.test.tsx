import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { resolvePreset, todayInDubai } from '@vamar/shared';
import ChequesScreen from '../../../app/(tabs)/cheques';
import { mockApi, sent } from '@/test/api';
import { building, calendarItem, cheque } from '@/test/fixtures';
import { pullToRefresh, renderApp } from '@/test/render';
import { routeState, router } from '@/test/router';

const today = todayInDubai();
const thisMonth = resolvePreset('this_month', today);
const periodQuery = { from: thisMonth.from, to: thisMonth.to, limit: '50' };

const page = [
  cheque(),
  cheque({
    id: 'chq-2',
    amountFils: 1_250_000,
    shared: true,
    shareBp: 5_000,
    status: 'bounced',
    tenantName: 'Sara Ali',
    chequeNo: null,
  }),
  cheque({ id: 'chq-3', dueDate: '2026-10-20', status: 'cleared', unitNo: '702' }),
];

beforeEach(() => {
  mockApi({
    'GET /api/owner/buildings': {
      body: { items: [building(), building({ id: 'bld-2', nameEn: 'Al Nada Villa' })] },
    },
    'GET /api/owner/cheques': { body: { items: page, nextCursor: null } },
    'GET /api/owner/calendar': {
      body: {
        items: [calendarItem({ date: thisMonth.from, endDate: thisMonth.from })],
        holidays: [],
      },
    },
  });
});

function lastQuery() {
  const all = sent('GET /api/owner/cheques');
  return Object.fromEntries(all[all.length - 1]?.query ?? []);
}

describe('Cheques', () => {
  it("lists this month's cheques grouped by due date", async () => {
    await renderApp(<ChequesScreen />);
    expect(await screen.findByText('5 Oct 2026')).toBeTruthy();
    expect(lastQuery()).toEqual(periodQuery);
    expect(screen.getByText('20 Oct 2026')).toBeTruthy();
    expect(screen.getAllByText('AED 25,000')).toHaveLength(2);
    expect(screen.getByText('AED 12,500')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 1204 · Ahmed Rahman')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 1204 · Sara Ali')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 702 · Ahmed Rahman')).toBeTruthy();
    expect(screen.getAllByText('Cheque no. 000123')).toHaveLength(2);
    expect(screen.getByText('Cheque no. —')).toBeTruthy();
    expect(screen.getByText('Your share (50%)')).toBeTruthy();
    // The status filter chip and the cheque both say "Bounced".
    expect(screen.getAllByText('Bounced')).toHaveLength(2);
  });

  it('opens a cheque', async () => {
    await renderApp(<ChequesScreen />);
    await fireEvent.press(await screen.findByText('Oasis Tower 1204 · Sara Ali'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/cheque/[id]',
      params: { id: 'chq-2' },
    });
  });

  it('filters by property and by status, and clears the filters again', async () => {
    await renderApp(<ChequesScreen />);
    await screen.findByText('5 Oct 2026');
    const allProperties = screen.getByRole('button', { name: 'All properties' });
    expect(allProperties.props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Al Nada Villa' }));
    await waitFor(() => {
      expect(lastQuery()).toMatchObject({ buildingId: 'bld-2' });
    });
    expect(
      screen.getByRole('button', { name: 'Al Nada Villa' }).props.accessibilityState,
    ).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Cleared' }));
    await waitFor(() => {
      expect(lastQuery()).toMatchObject({ buildingId: 'bld-2', status: 'cleared' });
    });

    await fireEvent.press(screen.getByRole('button', { name: 'All statuses' }));
    await fireEvent.press(screen.getByRole('button', { name: 'All properties' }));
    await waitFor(() => {
      expect(lastQuery()).toEqual(periodQuery);
    });
  });

  it('moves to the next month from the period chips, and seeds the status from the link', async () => {
    await renderApp(<ChequesScreen />);
    await screen.findByText('5 Oct 2026');
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    const next = resolvePreset('next_month', today);
    await waitFor(() => {
      expect(lastQuery()).toMatchObject({ from: next.from, to: next.to });
    });
    routeState.params = { status: 'bounced' };
    await renderApp(<ChequesScreen />);
    await waitFor(() => {
      expect(lastQuery()).toMatchObject({ status: 'bounced' });
    });
  });

  it("lists every cheque behind Home's Outstanding figure: upcoming and deposited", async () => {
    routeState.params = { status: 'pending' };
    await renderApp(<ChequesScreen />);
    await waitFor(() => {
      expect(lastQuery()).toMatchObject({ status: 'upcoming,deposited' });
    });
    expect(
      screen.getByRole('button', { name: 'Outstanding' }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByRole('button', { name: 'All statuses' }));
    await waitFor(() => {
      expect(lastQuery().status).toBeUndefined();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Outstanding' }));
    await waitFor(() => {
      expect(lastQuery()).toMatchObject({ status: 'upcoming,deposited' });
    });
    expect(router.setParams).toHaveBeenLastCalledWith({ status: 'pending' });
  });

  it('shows the cheques on a calendar with the List | Calendar toggle', async () => {
    await renderApp(<ChequesScreen />);
    await screen.findByText('5 Oct 2026');
    // The List view never needs the calendar, so it is fetched only once the Calendar is shown.
    expect(sent('GET /api/owner/calendar')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('tab', { name: 'Calendar' }));
    expect(await screen.findByText('Cheque due')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'All properties' })).toBeNull();
    const all = sent('GET /api/owner/calendar');
    expect(Object.fromEntries(all[all.length - 1]!.query)).toEqual({
      from: thisMonth.from,
      to: thisMonth.to,
      kinds: 'cheque_due,holiday',
    });
    // The calendar is fetched once the view is shown: wait for its day to carry the item.
    await fireEvent.press(await screen.findByLabelText(new RegExp(`^1 .*, 1 item$`)));
    expect(await screen.findByText('Cheque 000123 · Oasis Tower 1204')).toBeTruthy();
    // The day's cheques show right under the tapped day's month, not below every month.
    expect(
      within(screen.getByTestId(`calendar-month-${thisMonth.from.slice(0, 7)}`)).getByTestId(
        'calendar-day-list',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Cheque 000123 · Oasis Tower 1204'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/cheque/[id]',
      params: { id: 'chq-1' },
    });
    await fireEvent.press(screen.getByRole('tab', { name: 'List' }));
    expect(await screen.findByRole('button', { name: 'All properties' })).toBeTruthy();
  });

  it('lets go of the tapped calendar day when the period moves on', async () => {
    // The API answers each range with that range's items only.
    const item = calendarItem({ date: thisMonth.from, endDate: thisMonth.from });
    mockApi({
      'GET /api/owner/calendar': (req) => ({
        body: {
          items: req.query.get('from') === thisMonth.from ? [item] : [],
          holidays: [],
        },
      }),
    });
    await renderApp(<ChequesScreen />);
    await screen.findByText('5 Oct 2026');
    await fireEvent.press(screen.getByRole('tab', { name: 'Calendar' }));
    await fireEvent.press(await screen.findByLabelText(new RegExp(`^1 .*, 1 item$`)));
    expect(await screen.findByText('Cheque 000123 · Oasis Tower 1204')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    const next = resolvePreset('next_month', today);
    await waitFor(() => {
      const all = sent('GET /api/owner/calendar');
      expect(all[all.length - 1]?.query.get('from')).toBe(next.from);
    });
    // The day belongs to the period before: no "Nothing on this day" for it.
    expect(screen.queryByText('Nothing on this day.')).toBeNull();
  });

  it('loads the next page when the list reaches its end', async () => {
    mockApi({
      'GET /api/owner/cheques': (req) =>
        req.query.get('cursor') === 'p2'
          ? { body: { items: [cheque({ id: 'chq-9', dueDate: '2026-10-30' })], nextCursor: null } }
          : { body: { items: page, nextCursor: 'p2' } },
    });
    await renderApp(<ChequesScreen />);
    await screen.findByText('5 Oct 2026');
    await fireEvent(screen.getByText('5 Oct 2026'), 'endReached');
    expect(await screen.findByText('30 Oct 2026')).toBeTruthy();
    expect(lastQuery()).toMatchObject({ cursor: 'p2' });
  });

  it('reloads when pulled down', async () => {
    await renderApp(<ChequesScreen />);
    await screen.findByText('5 Oct 2026');
    mockApi({
      'GET /api/owner/cheques': {
        body: { items: [cheque({ dueDate: '2026-10-07' })], nextCursor: null },
      },
    });
    await pullToRefresh();
    expect(await screen.findByText('7 Oct 2026')).toBeTruthy();
    expect(screen.queryByText('5 Oct 2026')).toBeNull();
  });

  it('keeps the list on screen when a reload or the next page fails', async () => {
    mockApi({ 'GET /api/owner/cheques': { body: { items: page, nextCursor: 'p2' } } });
    await renderApp(<ChequesScreen />);
    await screen.findByText('5 Oct 2026');
    mockApi({ 'GET /api/owner/cheques': { status: 500, body: {} } });
    await fireEvent(screen.getByText('5 Oct 2026'), 'endReached');
    await waitFor(() => {
      expect(sent('GET /api/owner/cheques').at(-1)?.query.get('cursor')).toBe('p2');
    });
    await pullToRefresh();
    await waitFor(() => {
      expect(sent('GET /api/owner/cheques').at(-1)?.query.get('cursor')).toBeNull();
    });
    expect(screen.getByText('5 Oct 2026')).toBeTruthy();
    expect(screen.getByText('Oasis Tower 1204 · Sara Ali')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('shows placeholders while loading', async () => {
    mockApi({ 'GET /api/owner/cheques': () => new Promise(() => undefined) });
    await renderApp(<ChequesScreen />);
    expect(await screen.findByRole('button', { name: 'All properties' })).toBeTruthy();
    expect(screen.queryByText('No cheques match these filters.')).toBeNull();
    expect(screen.queryByText('AED 25,000')).toBeNull();
  });

  it('says when no cheque matches', async () => {
    mockApi({ 'GET /api/owner/cheques': { body: { items: [], nextCursor: null } } });
    await renderApp(<ChequesScreen />);
    expect(await screen.findByText('No cheques match these filters.')).toBeTruthy();
  });

  it('shows an error with a retry', async () => {
    mockApi({ 'GET /api/owner/cheques': { status: 500, body: {} } });
    await renderApp(<ChequesScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(sent('GET /api/owner/cheques')).toHaveLength(2);
    });
  });
});
