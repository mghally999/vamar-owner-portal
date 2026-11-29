import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import type { ReactNode } from 'react';
import { LangProvider } from '@/lib/i18n';
import { ThemeProvider } from '@/lib/theme';
import {
  Amount,
  EmptyState,
  ErrorState,
  HANGING_SLACK,
  Money,
  ProgressBar,
  StatusChip,
  Text,
} from '..';
import { ltr } from '@/lib/bidi';
import { BarChart } from '../bar-chart';
import { FilterChip } from '../filter-chip';
import { MonthSwitcher } from '../month-switcher';
import { PeriodSwitcher } from '../period-switcher';

const mockStore = new Map<string, string>();
jest.mock('@/lib/storage', () => ({
  getItem: (key: string) => Promise.resolve(mockStore.get(key) ?? null),
  setItem: (key: string, value: string) => {
    mockStore.set(key, value);
    return Promise.resolve();
  },
}));
jest.mock('expo-updates', () => ({ reloadAsync: () => Promise.resolve() }));

async function renderIn(lang: 'ar' | 'en', ui: ReactNode) {
  mockStore.set('lang', lang);
  return await render(
    <ThemeProvider>
      <LangProvider>{ui}</LangProvider>
    </ThemeProvider>,
  );
}

describe('owner app UI', () => {
  it('shows an amount with the currency in each language', async () => {
    await renderIn('en', <Amount fils={1_250_050} />);
    expect(await screen.findByText('AED')).toBeTruthy();
    expect(screen.getByText('12,500.50')).toBeTruthy();
  });

  it('shows the Arabic currency and a dash for a missing amount', async () => {
    await renderIn(
      'ar',
      <>
        <Amount fils={1_250_000} />
        <Amount fils={null} />
      </>,
    );
    expect(await screen.findByText('درهم')).toBeTruthy();
    expect(screen.getByText('12,500')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('labels cheque statuses', async () => {
    await renderIn('en', <StatusChip status="bounced" />);
    expect(await screen.findByText('Bounced')).toBeTruthy();
  });

  it('moves a month back and forward', async () => {
    const onChange = jest.fn();
    await renderIn('en', <MonthSwitcher value="2026-01-01" onChange={onChange} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Previous month' }));
    expect(onChange).toHaveBeenLastCalledWith('2025-12-01');
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-02-01');
  });

  it.each(['ar', 'en'] as const)(
    'mirrors the month chevrons only left to right (%s)',
    async (lang) => {
      await renderIn(lang, <MonthSwitcher value="2026-01-01" onChange={jest.fn()} />);
      await screen.findByRole('button', {
        name: lang === 'ar' ? 'الشهر السابق' : 'Previous month',
      });
      // The design's chevrons are drawn for right to left (previous ">", next "<"): in English
      // every chevron node (19 px) is mirrored, in Arabic none.
      const tree = JSON.stringify(screen.toJSON());
      const chevrons = tree.match(/"width":19/g)?.length ?? 0;
      const mirrored = tree.match(/"scaleX":-1/g)?.length ?? 0;
      expect(chevrons).toBeGreaterThan(0);
      expect(mirrored).toBe(lang === 'en' ? chevrons : 0);
    },
  );

  it('shows a hero amount and the empty and error states without optional parts', async () => {
    await renderIn(
      'en',
      <>
        <Amount fils={500_000} size="hero" />
        <EmptyState title="No cheques" body="Nothing due this month" />
        <EmptyState title="No disputes" />
        <ErrorState />
      </>,
    );
    expect(await screen.findByText('5,000')).toBeTruthy();
    expect(screen.getByText('Nothing due this month')).toBeTruthy();
    expect(screen.getByText('No disputes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('keeps the progress bar between 0 and 100 %', async () => {
    await renderIn(
      'en',
      <>
        <ProgressBar pct={140} />
        <ProgressBar pct={-5} />
      </>,
    );
    const bars = await screen.findAllByRole('progressbar');
    expect(
      bars.map((b) => (b.props as { accessibilityValue: { now: number } }).accessibilityValue.now),
    ).toEqual([100, 0]);
    const tree = JSON.stringify(screen.toJSON());
    expect(tree).toContain('"width":"100%"');
    expect(tree).toContain('"width":"0%"');
  });

  it('keeps chip labels on one line, so Android cannot hide their last word', async () => {
    await renderIn(
      'en',
      <>
        <FilterChip label="Al Noor Tower" active={false} onPress={() => undefined} />
        <PeriodSwitcher
          value={{ kind: 'preset', preset: 'this_month' }}
          onChange={() => undefined}
        />
      </>,
    );
    expect((await screen.findByText('Al Noor Tower')).props.numberOfLines).toBe(1);
    expect(screen.getByText('This year').props.numberOfLines).toBe(1);
  });

  it('lets a long chip label take a second line within a wider chip, instead of cutting it', async () => {
    const long = 'Building staff salaries (guard, cleaners, supervisor)';
    await renderIn('en', <FilterChip label={long} active={false} onPress={() => undefined} />);
    expect((await screen.findByText(long)).props.numberOfLines).toBe(2);
    expect(
      StyleSheet.flatten(screen.getByRole('button', { name: long }).props.style),
    ).toMatchObject({ maxWidth: 240, minHeight: 36 });
  });

  it.each([
    ['android', undefined],
    ['ios', ['tabular-nums']],
    ['web', ['tabular-nums']],
  ] as const)(
    'draws tabular digits on %s only where they are measured too',
    async (os, variant) => {
      jest.replaceProperty(Platform, 'OS', os);
      await renderIn('en', <Text tnum>AED 5,083</Text>);
      expect(StyleSheet.flatten(screen.getByText('AED 5,083').props.style).fontVariant).toEqual(
        variant,
      );
    },
  );

  it('keeps an amount whole in a row and breaks lines greedily on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderIn('en', <Money fils={508_300} />);
    const amount = screen.getByText('AED 5,083');
    expect(StyleSheet.flatten(amount.props.style)).toMatchObject({ flexShrink: 0 });
    expect(amount.props.textBreakStrategy).toBe('simple');
  });

  it.each([
    ['android', true],
    ['ios', false],
    ['web', false],
  ] as const)('leaves a line room to stay whole on %s: %s', async (os, slack) => {
    jest.replaceProperty(Platform, 'OS', os);
    await renderIn('en', <Text>VAT</Text>);
    expect(screen.getByText('VAT').props.children).toBe(slack ? `VAT${HANGING_SLACK}` : 'VAT');
  });

  it.each([
    ['ar', 'rtl'],
    ['en', 'ltr'],
  ] as const)(
    'lays a line out in the app direction, whatever its first letter (%s)',
    async (lang, direction) => {
      jest.replaceProperty(Platform, 'OS', 'web');
      await renderIn(lang, <Text>Majid Al Nuaimi</Text>);
      expect(StyleSheet.flatten(screen.getByText('Majid Al Nuaimi').props.style)).toMatchObject({
        writingDirection: direction,
      });
    },
  );

  it('copies a selectable text on Android as it is, with no hair space', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderIn('en', <Text selectable>TD-1-0001</Text>);
    expect(screen.getByText('TD-1-0001').props.children).toBe('TD-1-0001');
  });

  it('adds no room to an empty text on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderIn('en', <Text testID="empty">{''}</Text>);
    expect(screen.getByTestId('empty').props.children).toBe('');
  });

  it('draws a new amount in a new text view, as a reused list row does', async () => {
    const view = await renderIn('en', <Money fils={2_050_000} />);
    const before = screen.getByText('AED 20,500');
    await view.rerender(
      <ThemeProvider>
        <LangProvider>
          <Money fils={508_300} />
        </LangProvider>
      </ThemeProvider>,
    );
    expect(screen.getByText('AED 5,083')).not.toBe(before);
  });

  it.each(['en', 'ar'] as const)('shows no chart scale without any amount (%s)', async (lang) => {
    await renderIn(
      lang,
      <BarChart
        points={[
          { key: '2026-01', rentFils: 0, expensesFils: 0 },
          { key: '2026-02', rentFils: 0, expensesFils: 0 },
        ]}
      />,
    );
    expect(screen.queryByText('0.01')).toBeNull();
    expect(screen.queryByText(/^0(\.\d+)?$/)).toBeNull();
  });

  it('names chart months whole: in full in Arabic, three letters in English, numbers past six', async () => {
    const months = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        key: `2026-${String(i + 7).padStart(2, '0')}`.replace('2026-13', '2027-01'),
        rentFils: 100,
        expensesFils: 0,
      }));
    const first = await renderIn('ar', <BarChart points={months(6).slice(5)} />);
    expect(screen.getByText('ديسمبر')).toBeTruthy();
    await first.unmount();
    const second = await renderIn('en', <BarChart points={months(6).slice(5)} />);
    expect(screen.getByText('Dec')).toBeTruthy();
    await second.unmount();
    const year = Array.from({ length: 12 }, (_, i) => ({
      key: `2026-${String(i + 1).padStart(2, '0')}`,
      rentFils: 100_000,
      expensesFils: 0,
    }));
    await renderIn('ar', <BarChart points={year} />);
    // January, June and July are 1, 6 and 7, not the same letter three times.
    for (const n of ['1', '6', '7', '12']) expect(screen.getByText(n)).toBeTruthy();
  });

  it('shows the largest month as the chart scale', async () => {
    await renderIn(
      'en',
      <BarChart
        points={[
          { key: '2026-01', rentFils: 750_000, expensesFils: 0 },
          { key: '2026-02', rentFils: 0, expensesFils: 120_000 },
        ]}
      />,
    );
    expect(screen.getByText('7,500')).toBeTruthy();
  });

  it('keeps the minus of a negative amount in front in Arabic, and positives as they were', async () => {
    await renderIn('ar', <Amount fils={-507_500} />);
    expect(screen.getByText(ltr('-5,075'))).toBeTruthy();
    expect(screen.queryByText('-5,075')).toBeNull();
    await renderIn('ar', <Amount fils={507_500} />);
    expect(screen.getByText('5,075')).toBeTruthy();
  });

  it('offers a retry on the error state', async () => {
    const onRetry = jest.fn();
    await renderIn('en', <ErrorState onRetry={onRetry} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
