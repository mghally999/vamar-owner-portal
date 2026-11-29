/**
 * Failed actions are never silent. Every mutation error reaches the query client's MutationCache
 * (see `createQueryClient`); unless the code that started the action took the error itself, a
 * translated notice is shown for it.
 *
 * "Took the error itself" means: the action was started with `mutateAsync` (the caller holds the
 * promise and shows the failure where it belongs, such as inside a dialog), or with `mutate` and
 * its own `onError`. A plain `mutate(vars)` leaves the error to the notice. Mutations whose
 * failure is shown on the page already (a live preview, a status line) set `meta.silent`.
 */
import {
  MutationCache,
  QueryClient,
  useMutation as useQueryMutation,
  type DefaultError,
  type QueryClientConfig,
  type UseMutationOptions,
  type UseMutationResult,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import { ApiRequestError } from './api';

// Notices ------------------------------------------------------------------------------------------

export interface ActionNotice {
  id: number;
  error: unknown;
}

let notices: ActionNotice[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function showActionError(error: unknown): void {
  // The same failure reported twice (a retry of one action) shows once.
  if (notices.some((n) => n.error === error)) return;
  notices = [...notices.slice(-2), { id: nextId++, error }];
  emit();
}

export function dismissActionNotice(id: number): void {
  notices = notices.filter((n) => n.id !== id);
  emit();
}

export function subscribeActionNotices(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getActionNotices(): ActionNotice[] {
  return notices;
}

/** Test helper: forget every notice. */
export function clearActionNotices(): void {
  notices = [];
  emit();
}

// Who handles an error ------------------------------------------------------------------------------

const handled = new WeakSet<object>();
/** Errors of mutations that may show a notice (not silent, not a lost session). */
const notifiable = new WeakSet<object>();

/** Marks an error as shown by the caller, so the global notice leaves it alone. */
export function markErrorHandled(e: unknown): void {
  if (typeof e === 'object' && e !== null) handled.add(e);
}

function isHandled(e: unknown): boolean {
  return typeof e === 'object' && e !== null && handled.has(e);
}

/** The global handler: waits until the caller had its turn, then shows what nobody took. */
export function onMutationError(error: unknown, meta: Record<string, unknown> | undefined): void {
  if (meta?.['silent'] === true) return;
  // A lost session already sends the user to the sign-in page.
  if (error instanceof ApiRequestError && error.status === 401) return;
  if (typeof error === 'object' && error !== null) notifiable.add(error);
  // The caller's catch runs once the mutation has finished its own callbacks, a few microtasks
  // after this; a macrotask later every promise handler has run.
  setTimeout(() => {
    if (!isHandled(error)) showActionError(error);
  }, 0);
}

/**
 * The safety net for `void x.mutateAsync(...).then(...)` without a catch: the promise was taken,
 * so the error counts as handled, but nobody showed it. When such a rejection reaches the window
 * unhandled, the notice shows it after all.
 */
export function onUnhandledRejection(event: PromiseRejectionEvent): void {
  const reason: unknown = event.reason;
  if (typeof reason !== 'object' || reason === null || !notifiable.has(reason)) return;
  event.preventDefault();
  showActionError(reason);
}

export function installUnhandledActionNotice(target: Window = window): () => void {
  target.addEventListener('unhandledrejection', onUnhandledRejection);
  return () => {
    target.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}

export function createQueryClient(config: QueryClientConfig = {}): QueryClient {
  return new QueryClient({
    ...config,
    mutationCache: new MutationCache({
      onError: (error, _vars, _ctx, mutation) => {
        onMutationError(error, mutation.meta);
      },
    }),
  });
}

/**
 * `useMutation` from TanStack Query, with the bookkeeping above: `mutateAsync` and `mutate` with an
 * `onError` mark their errors as handled.
 */
export function useMutation<
  TData = unknown,
  TError = DefaultError,
  TVariables = void,
  TContext = unknown,
>(
  options: UseMutationOptions<TData, TError, TVariables, TContext>,
): UseMutationResult<TData, TError, TVariables, TContext> {
  const m = useQueryMutation(options);
  const { mutateAsync } = m;
  type Args = Parameters<typeof mutateAsync>;
  const wrapped = useMemo(
    () => ({
      mutateAsync: (...args: Args) =>
        mutateAsync(...args).catch((e: unknown) => {
          markErrorHandled(e);
          throw e;
        }),
      mutate: (...args: Args) => {
        const [vars, opts] = args;
        const own = opts?.onError;
        const call = (
          own
            ? [
                vars,
                {
                  ...opts,
                  onError: (...cb: Parameters<typeof own>) => {
                    markErrorHandled(cb[0]);
                    return own(...cb);
                  },
                },
              ]
            : args
        ) as Args;
        void mutateAsync(...call).catch(() => undefined);
      },
    }),
    [mutateAsync],
  );
  return { ...m, ...wrapped } as UseMutationResult<TData, TError, TVariables, TContext>;
}
