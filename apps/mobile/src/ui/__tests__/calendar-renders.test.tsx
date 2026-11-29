import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { useState } from 'react';
import { View } from 'react-native';
import type { CalendarItem, PlainDate } from '@/lib/shared';
import * as theme from '@/lib/theme';
import { Legend, MonthGrid, YearGrid } from '@/ui/calendar';
import { renderApp } from '@/test/render';

const byDay = new Map<string, CalendarItem[]>();
const holidays = new Set<string>();

/** A year of month grids, as the Cheques calendar shows for a 12-month period. */
function Year() {
  const [selected, setSelected] = useState<PlainDate | null>(null);
  return (
    <View>
      {Array.from({ length: 12 }, (_, i) => (
        <MonthGrid
          key={i}
          year={2026}
          month={i + 1}
          weekStart="monday"
          today={'2026-11-21' as PlainDate}
          selected={selected}
          byDay={byDay}
          holidays={holidays}
          onSelect={setSelected}
        />
      ))}
    </View>
  );
}

describe('calendar grids', () => {
  it('re-render only the days whose selection changed when a day is tapped', async () => {
    const spy = jest.spyOn(theme, 'useTheme');
    await renderApp(<Year />, { signedIn: false });
    const day = await screen.findByLabelText('15 Mar 2026');
    const afterMount = spy.mock.calls.length;
    await fireEvent.press(day);
    const firstTap = spy.mock.calls.length - afterMount;
    expect(firstTap).toBeLessThanOrEqual(6);
    expect(screen.getByLabelText('15 Mar 2026').props.accessibilityState).toMatchObject({
      selected: true,
    });
    const beforeSecond = spy.mock.calls.length;
    await fireEvent.press(screen.getByLabelText('16 Mar 2026'));
    const secondTap = spy.mock.calls.length - beforeSecond;
    expect(screen.getByLabelText('15 Mar 2026').props.accessibilityState).toMatchObject({
      selected: false,
    });
    // Every useTheme call is one component rendering. A year has 504 day cells (1,407 renders
    // per tap before the cells were memoised); only the old and the new selected day render.
    expect(secondTap).toBeLessThanOrEqual(12);
  });
});

describe('a day whose fill changes', () => {
  it('is drawn as a new rounded view, so Android keeps its corners', async () => {
    await renderApp(<Year />, { signedIn: false });
    const before = await screen.findByTestId('day-2026-03-18');
    await fireEvent.press(screen.getByLabelText('18 Mar 2026'));
    const after = screen.getByTestId('day-2026-03-18');
    expect(after).not.toBe(before);
    expect(StyleSheet.flatten(after.props.style)).toMatchObject({ borderRadius: 12 });
  });
});

describe('the calendar legend', () => {
  it('draws contract dates as a ring, so they never look like an event', async () => {
    await renderApp(<Legend />, { signedIn: false });
    const contract = StyleSheet.flatten(screen.getByTestId('dot-contract_end').props.style);
    const event = StyleSheet.flatten(screen.getByTestId('dot-event').props.style);
    expect(contract.backgroundColor).toBeUndefined();
    expect(contract.borderWidth).toBeGreaterThan(0);
    expect(event.backgroundColor).toBeDefined();
    expect(event.borderWidth).toBeUndefined();
  });
});

describe('the year view', () => {
  it('heads each mini month with one letter per weekday, whole, in both languages', async () => {
    const year = (
      <YearGrid
        year={2026}
        weekStart="saturday"
        today={'2026-11-21' as PlainDate}
        byDay={byDay}
        holidays={holidays}
        onOpenMonth={() => undefined}
      />
    );
    const first = await renderApp(year, { signedIn: false, lang: 'ar' });
    // Saturday was cut to "س…" from two letters.
    expect(screen.getAllByText('س')).toHaveLength(12);
    expect(screen.queryByText('سب')).toBeNull();
    await first.unmount();
    await renderApp(year, { signedIn: false });
    expect(screen.getAllByText('W')).toHaveLength(12);
  });
});

describe('a year view day with an item', () => {
  it('keeps the dot room in every day, so numbers stay on one line', async () => {
    const withItem = new Map<string, CalendarItem[]>([
      [
        '2026-03-18',
        [
          {
            kind: 'cheque_due',
            id: 'cheque:chq-1',
            date: '2026-03-18',
            endDate: '2026-03-18',
            titleAr: 'شيك',
            titleEn: 'Cheque',
            entityType: 'cheque',
            entityId: 'chq-1',
            amountFils: 100,
            status: 'upcoming',
            unitId: 'unit-1',
            buildingId: 'bld-1',
            allDay: true,
          } as CalendarItem,
        ],
      ],
    ]);
    await renderApp(
      <YearGrid
        year={2026}
        weekStart="monday"
        today={'2026-11-21' as PlainDate}
        byDay={withItem}
        holidays={holidays}
        onOpenMonth={() => undefined}
      />,
      { signedIn: false },
    );
    // One coloured dot; every other day keeps the same room, empty.
    expect(screen.getAllByTestId('year-dot')).toHaveLength(1);
    const room = screen.getAllByTestId('year-dot-room');
    expect(room.length).toBeGreaterThan(300);
    expect(StyleSheet.flatten(room[0]!.props.style)).toMatchObject({ height: 3 });
  });
});
