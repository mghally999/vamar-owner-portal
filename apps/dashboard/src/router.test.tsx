// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken, setCachedUser } from '@/lib/api';
import { AuthProvider, useAuth, type AuthState } from '@/lib/auth';
import { LangProvider } from '@/lib/i18n';
import { router as appRouter } from '@/router';
import { mockApi, reply, type Reply } from '@/test/api';
import { overview, staffUser } from '@/test/fixtures';
import { reportSummary, v2Routes } from '@/test/fixtures-v2';
import { testQueryClient } from '@/test/render';

vi.mock('@/lib/firebase', () => ({
  firebaseEmailLogin: vi.fn(),
  firebaseSendVerificationEmail: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setAccessToken(null);
  setCachedUser(null);
});

/** The neutral loader: a status region with nothing of the shell in it. */
function expectLoader(text: HTMLElement) {
  expect(text.closest('[role="status"]')).toBeTruthy();
  expect(screen.queryByRole('navigation')).toBeNull();
}

/** A session refresh the test answers when it chooses. */
type RefreshAnswer = Reply | { accessToken: string; user: unknown };
function heldRefresh() {
  let answer: (value: RefreshAnswer) => void = () => undefined;
  const pending = new Promise<RefreshAnswer>((resolve) => {
    answer = resolve;
  });
  return {
    handler: () => pending,
    answer: (value: RefreshAnswer) => {
      answer(value);
    },
  };
}

/** The app as main.tsx mounts it, on a memory history, with a stored session flag. */
function renderWithStoredSession(path: string, refresh: () => Promise<unknown>) {
  localStorage.clear();
  localStorage.setItem('vamar.lang', 'en');
  localStorage.setItem('vamar_staff_session', '1');
  const api = mockApi(
    v2Routes({
      'POST /api/auth/staff/refresh': refresh,
      'GET /api/staff/overview': overview(),
      'GET /api/staff/reports/summary': reportSummary(),
      'GET /api/staff/staff': { items: [] },
    }),
  );
  const queryClient = testQueryClient();
  const router = createRouter({
    routeTree: appRouter.routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { auth: undefined as unknown as AuthState, queryClient },
  });
  const visited: string[] = [];
  router.subscribe('onResolved', (e) => {
    visited.push(e.toLocation.pathname);
  });
  function App() {
    const auth = useAuth();
    return <RouterProvider router={router} context={{ auth, queryClient }} />;
  }
  render(
    <LangProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryClientProvider>
    </LangProvider>,
  );
  /** Every request other than the session refresh. */
  const protectedCalls = () => api.calls.filter((c) => c.path !== '/api/auth/staff/refresh');
  return { api, router, visited, protectedCalls };
}

describe('protected routes while the session is checked', () => {
  it.each(['/', '/staff', '/audit', '/settings', '/cheques'])(
    'a visitor whose session ended on %s sends no page request and lands on the login',
    async (path) => {
      const refresh = heldRefresh();
      const { router, protectedCalls } = renderWithStoredSession(path, refresh.handler);
      expectLoader(await screen.findByText('Loading…'));
      // Give the router and any page time to start their requests: none may go out.
      await new Promise((r) => setTimeout(r, 50));
      expect(protectedCalls()).toEqual([]);
      expect(screen.queryByRole('navigation')).toBeNull();

      refresh.answer(reply(401, { error: { code: 'unauthenticated', message: 'No session' } }));
      expect(await screen.findByRole('heading', { name: 'Staff sign-in' })).toBeTruthy();
      expect(router.state.location.pathname).toBe('/login');
      expect(protectedCalls()).toEqual([]);
      expect(localStorage.getItem('vamar_staff_session')).toBeNull();
    },
  );

  it('a signed-in user waits on a neutral loader, never sees the login, and gets the page', async () => {
    const refresh = heldRefresh();
    const { api, visited, protectedCalls } = renderWithStoredSession('/', refresh.handler);
    expectLoader(await screen.findByText('Loading…'));
    expect(screen.queryByRole('heading', { name: 'Staff sign-in' })).toBeNull();
    expect(protectedCalls()).toEqual([]);

    refresh.answer({ accessToken: 'access-1', user: staffUser('admin') });
    expect(await screen.findByText('Mariam Haddad')).toBeTruthy();
    expect(await screen.findByText('Expected rent')).toBeTruthy();
    expect(visited).not.toContain('/login');
    expect(api.to('POST', '/api/auth/staff/refresh')).toHaveLength(1);
    // The page's requests go out with the restored session's token, and none before it (a slower
    // runner can show the labels before the overview request has left, so it is waited for).
    await vi.waitFor(() => {
      expect(api.to('GET', '/api/staff/overview').length).toBeGreaterThan(0);
    });
    for (const call of api.to('GET', '/api/staff/overview'))
      expect(call.headers.get('authorization')).toBe('Bearer access-1');
  });

  it('a visitor without a stored session goes straight to the login, with no request', async () => {
    localStorage.clear();
    localStorage.setItem('vamar.lang', 'en');
    const api = mockApi({});
    const queryClient = testQueryClient();
    const router = createRouter({
      routeTree: appRouter.routeTree,
      history: createMemoryHistory({ initialEntries: ['/staff'] }),
      context: { auth: undefined as unknown as AuthState, queryClient },
    });
    function App() {
      const auth = useAuth();
      return <RouterProvider router={router} context={{ auth, queryClient }} />;
    }
    render(
      <LangProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <App />
          </AuthProvider>
        </QueryClientProvider>
      </LangProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Staff sign-in' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(api.calls).toEqual([]);
  });
});
