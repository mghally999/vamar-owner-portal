import { act, render, screen } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';
import { PeriodProvider, usePeriod } from '@/lib/period';
import { useDubaiToday } from '@/lib/use-dubai-today';

function Shown() {
  const { period } = usePeriod();
  return <Text>{`${period.from} ${period.to}`}</Text>;
}

describe('the period while the app stays open', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('moves "this month" on when the owner comes back after the month ended in Dubai', async () => {
    // 23:00 on 31 October in Dubai (UTC+4).
    jest.useFakeTimers({
      now: new Date('2026-10-31T19:00:00Z'),
      doNotFake: ['nextTick', 'queueMicrotask'],
    });
    let emit: ((s: AppStateStatus) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      emit = listener as (s: AppStateStatus) => void;
      return { remove: jest.fn() } as never;
    });
    function Root() {
      return (
        <PeriodProvider today={useDubaiToday()}>
          <Shown />
        </PeriodProvider>
      );
    }
    await render(<Root />);
    expect(screen.getByText('2026-10-01 2026-10-31')).toBeTruthy();
    // 01:00 on 1 November in Dubai, the app in the background meanwhile.
    jest.setSystemTime(new Date('2026-10-31T21:00:00Z'));
    await act(() => {
      emit?.('background');
      emit?.('active');
    });
    expect(screen.getByText('2026-11-01 2026-11-30')).toBeTruthy();
  });
});
