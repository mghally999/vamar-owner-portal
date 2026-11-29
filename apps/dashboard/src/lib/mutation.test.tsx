// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ActionNotices } from '@/ui/action-notices';
import { ApiRequestError } from './api';
import { LangProvider } from './i18n';
import {
  clearActionNotices,
  createQueryClient,
  getActionNotices,
  onUnhandledRejection,
  useMutation,
} from './mutation';

afterEach(() => {
  cleanup();
  clearActionNotices();
  localStorage.clear();
});

type Start = (m: ReturnType<typeof useMutation<unknown, Error, number>>) => void;

function Harness({ start, meta }: { start: Start; meta?: Record<string, unknown> }) {
  const m = useMutation<unknown, Error, number>({
    mutationFn: (n: number) =>
      Promise.reject(
        n === 0 ? new TypeError('Failed to fetch') : new ApiRequestError(n, 'x', 'server text'),
      ),
    ...(meta ? { meta } : {}),
  });
  return (
    <button
      type="button"
      onClick={() => {
        start(m);
      }}
    >
      go
    </button>
  );
}

function renderHarness(start: Start, meta?: Record<string, unknown>, lang: 'ar' | 'en' = 'en') {
  localStorage.setItem('vamar.lang', lang);
  const qc = createQueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrap = (ui: ReactNode) => (
    <LangProvider>
      <QueryClientProvider client={qc}>
        {ui}
        <ActionNotices />
      </QueryClientProvider>
    </LangProvider>
  );
  render(wrap(<Harness start={start} {...(meta ? { meta } : {})} />));
}

async function click() {
  await act(async () => {
    screen.getByRole('button', { name: 'go' }).click();
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe('global mutation error notice', () => {
  it('shows a translated notice for a fire-and-forget action, never the server text', async () => {
    renderHarness((m) => {
      m.mutate(500);
    });
    await click();
    expect(screen.getByRole('alert').textContent).toContain('The server had a problem');
    expect(screen.queryByText(/server text/)).toBeNull();
    act(() => {
      screen.getByRole('button', { name: 'Dismiss' }).click();
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names the reason: no permission, conflict, offline; in Arabic too', async () => {
    renderHarness((m) => {
      m.mutate(403);
    });
    await click();
    expect(screen.getByRole('alert').textContent).toContain('You do not have permission');
    cleanup();
    clearActionNotices();
    renderHarness(
      (m) => {
        m.mutate(0);
      },
      undefined,
      'ar',
    );
    await click();
    expect(screen.getByRole('alert').textContent).toContain('تعذّر الاتصال بالخادم');
  });

  it('leaves the error to the caller that holds the promise or passes onError', async () => {
    let caught: unknown = null;
    renderHarness((m) => {
      m.mutateAsync(409).catch((e: unknown) => {
        caught = e;
      });
    });
    await click();
    expect(caught).toBeInstanceOf(ApiRequestError);
    expect(screen.queryByRole('alert')).toBeNull();

    cleanup();
    let own = 0;
    renderHarness((m) => {
      m.mutate(422, {
        onError: () => {
          own += 1;
        },
      });
    });
    await click();
    expect(own).toBe(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still shows an action error whose promise was taken but never caught', async () => {
    let lost: unknown = null;
    renderHarness((m) => {
      m.mutateAsync(500).catch((e: unknown) => {
        lost = e;
      });
    });
    await click();
    expect(screen.queryByRole('alert')).toBeNull();
    // What the window reports for `void m.mutateAsync(...).then(...)` with no catch.
    const prevent = { called: false };
    act(() => {
      onUnhandledRejection({
        reason: lost,
        preventDefault: () => {
          prevent.called = true;
        },
      } as unknown as PromiseRejectionEvent);
    });
    expect(prevent.called).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('The server had a problem');
    // Other rejections are left alone.
    onUnhandledRejection({ reason: new Error('other') } as unknown as PromiseRejectionEvent);
    expect(getActionNotices()).toHaveLength(1);
  });

  it('stays quiet for a silent mutation and for a lost session', async () => {
    renderHarness(
      (m) => {
        m.mutate(500);
      },
      { silent: true },
    );
    await click();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    renderHarness((m) => {
      m.mutate(401);
    });
    await click();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
