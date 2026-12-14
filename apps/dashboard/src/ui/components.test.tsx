// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlainDate } from '@vamar/shared';
import { ApiRequestError } from '@/lib/api';
import { LangProvider } from '@/lib/i18n';
import { applyTheme, setTheme } from '@/lib/theme';
import { ChequeGrid, type GridRowDraft } from './cheque-grid';
import { KindChip } from '@/pages/expenses';
import { Amount, ChequeStatusChip, ErrorState, Select } from './primitives';

afterEach(cleanup);

function withLang(lang: 'ar' | 'en', ui: React.ReactNode) {
  localStorage.setItem('vamar.lang', lang);
  return render(<LangProvider>{ui}</LangProvider>);
}

describe('chips', () => {
  it('stay on one line and do not shrink inside a phone card row', () => {
    // A card cell breaks long words anywhere; a chip that wraps or shrinks showed "Fix/ed".
    withLang('ar', <KindChip kind="fixed" />);
    withLang('en', <ChequeStatusChip status="upcoming" />);
    for (const chip of [screen.getByText('ثابتة'), screen.getByText('Upcoming')]) {
      expect(chip.className.split(' ')).toEqual(
        expect.arrayContaining(['whitespace-nowrap', 'shrink-0']),
      );
    }
  });
});

describe('Select', () => {
  it('ends a long option in an ellipsis rather than cutting it mid-word', () => {
    withLang(
      'ar',
      <Select aria-label="split">
        <option>تلقائي (حسب المساحة عندما تكون معروفة لكل الوحدات)</option>
      </Select>,
    );
    expect(screen.getByRole('combobox', { name: 'split' }).className.split(' ')).toContain(
      'truncate',
    );
  });

  it('keeps a width given anywhere in its classes instead of filling the row', () => {
    // "h-9 w-48" used to get w-full as well, so a file's document type filled its whole row.
    withLang(
      'en',
      <>
        <Select aria-label="narrow" className="h-9 w-48 text-[13px]" />
        <Select aria-label="first" className="w-40" />
        <Select aria-label="plain" className="h-9" />
      </>,
    );
    const classes = (name: string) => screen.getByRole('combobox', { name }).className.split(' ');
    expect(classes('narrow')).not.toContain('w-full');
    expect(classes('narrow')).toContain('w-48');
    expect(classes('first')).not.toContain('w-full');
    expect(classes('plain')).toContain('w-full');
  });
});

describe('Amount', () => {
  it('puts the currency after the number in Arabic and before it in English', () => {
    const ar = withLang('ar', <Amount fils={1_250_000} />);
    expect(ar.container.textContent).toBe('12,500درهم');
    cleanup();
    const en = withLang('en', <Amount fils={1_250_050} />);
    expect(en.container.textContent).toBe('AED12,500.50');
  });

  it('keeps the minus in front of a negative amount in Arabic', () => {
    const { container } = withLang('ar', <Amount fils={-2_905_500} />);
    const number = container.querySelector('.tnum');
    expect(number?.textContent).toBe('-29,055');
    // Without its own direction the number takes the page's RTL and shows as "29,055-".
    expect(number?.getAttribute('dir')).toBe('ltr');
  });

  it('shows a dash when there is no amount', () => {
    expect(withLang('en', <Amount fils={null} />).container.textContent).toBe('—');
  });
});

const ROWS: GridRowDraft[] = [1, 2, 3, 4].map((seq) => ({
  seq,
  dueDate: `2026-0${seq * 3 - 2}-01` as PlainDate,
  amountText: '',
  chequeNo: '',
  bankName: '',
}));

function Grid({ initial = ROWS }: { initial?: GridRowDraft[] }) {
  const [rows, setRows] = useState(initial);
  return <ChequeGrid rows={rows} annualRentFils={10_000_000} onChange={setRows} />;
}

describe('ChequeGrid', () => {
  it('counts missing rows and fills equal amounts that match the rent', async () => {
    withLang('en', <Grid />);
    expect(screen.getByText('4 rows still need an amount, number or bank')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Fill equal amounts' }));
    for (const seq of [1, 2, 3, 4]) {
      expect(screen.getByLabelText<HTMLInputElement>(`Amount ${seq}`).value).toBe('25000');
    }
    expect(screen.getByText('matches the annual rent')).toBeTruthy();
  });

  it('shows how far a typed total is from the rent', async () => {
    withLang('en', <Grid />);
    await userEvent.type(screen.getByLabelText('Amount 1'), '40,000');
    expect(screen.getByText('60,000 short of the annual rent')).toBeTruthy();
  });

  it('keeps locked rows read-only and leaves them out of the equal split', async () => {
    const locked = ROWS.map((r, i) =>
      i === 0 ? { ...r, amountText: '1000', chequeNo: '1', bankName: 'ENBD', locked: true } : r,
    );
    withLang('en', <Grid initial={locked} />);
    const first = screen.getByLabelText<HTMLInputElement>('Amount 1');
    expect(first.disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Fill equal amounts' }));
    expect(first.value).toBe('1000');
  });

  it('lets each due-date picker narrow to fit a phone card row', () => {
    withLang('en', <Grid />);
    // The phone card gives the picker less than its 224 px; the field must shrink, the calendar
    // button must not, or the button is cut off at the card edge.
    const input = screen.getByLabelText('Due date 1');
    expect(input.className.split(' ')).toContain('min-w-0');
    const picker = input.parentElement?.parentElement;
    expect(picker?.className.split(' ')).toContain('min-w-0');
    const button = input.parentElement?.querySelector('button');
    expect(button?.className.split(' ')).toContain('shrink-0');
  });

  it('has no accessibility violations in Arabic', async () => {
    const { container } = withLang('ar', <Grid />);
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('remembers the choice and sets data-theme, except for the default theme', () => {
    setTheme('white');
    expect(document.documentElement.dataset['theme']).toBe('white');
    expect(localStorage.getItem('vamar.theme')).toBe('white');
    setTheme('default');
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });

  it('ignores an unknown stored value', () => {
    localStorage.setItem('vamar.theme', 'neon');
    applyTheme();
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });
});

describe('ErrorState', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries every 10 s even when the page re-renders it with a new callback', () => {
    vi.useFakeTimers();
    const calls: number[] = [];
    const view = withLang('en', <ErrorState onRetry={() => calls.push(0)} />);
    expect(screen.getByRole('alert').textContent).toContain('Retry');
    // Pages pass an inline arrow, so every render brings a new one; before, each restarted the timer.
    for (let i = 1; i <= 4; i += 1) {
      vi.advanceTimersByTime(3_000);
      view.rerender(
        <LangProvider>
          <ErrorState onRetry={() => calls.push(i)} />
        </LangProvider>,
      );
    }
    // 12 s have passed: one retry, made with the callback current at 10 s.
    expect(calls).toEqual([3]);
    vi.advanceTimersByTime(10_000);
    expect(calls).toEqual([3, 4]);
  });

  it('says a 403 is a permission refusal and never waits for the database', () => {
    vi.useFakeTimers();
    const calls: number[] = [];
    withLang(
      'ar',
      <ErrorState
        error={new ApiRequestError(403, 'forbidden', 'Requires admin role')}
        onRetry={() => calls.push(1)}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('ليست لديك صلاحية لهذا الإجراء.');
    expect(screen.queryByRole('button')).toBeNull();
    vi.advanceTimersByTime(30_000);
    expect(calls).toEqual([]);
  });

  it('does not retry on its own without a callback', () => {
    vi.useFakeTimers();
    withLang('en', <ErrorState message="Gone" />);
    vi.advanceTimersByTime(30_000);
    expect(screen.getByRole('alert').textContent).toBe('Gone');
  });
});
