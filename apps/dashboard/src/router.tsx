import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
  redirect,
  useRouter,
  type AnyRoute,
} from '@tanstack/react-router';
import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { useAuth, type AuthState } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { AppShell, Page } from '@/ui/shell';
import { EmptyState, PageHeader, Skeleton } from '@/ui/primitives';
import { LoginPage } from '@/pages/login';
import { V2_PAGES } from '@/v2';

interface RouterContext {
  auth: AuthState;
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => <Outlet />,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
});

/** A lazy page whose code can be fetched before it is shown. */
interface PrefetchablePage {
  prefetch?: () => Promise<unknown>;
}

/** Shown instead of the shell while the stored session is being checked. */
function SessionPending() {
  const { t } = useI18n();
  return (
    <div role="status" className="flex min-h-dvh items-center justify-center bg-bg">
      <span
        className="size-6 rounded-full border-2 border-primary border-t-transparent motion-safe:animate-spin"
        aria-hidden
      />
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}

/**
 * The shell and its pages mount only for a completed sign-in. While the stored session is still
 * being checked nothing protected mounts, so a visitor whose session has ended sends none of the
 * pages' requests (each a 401) on the way to the login page. The page's code downloads meanwhile,
 * so a signed-in start is no slower than when the shell rendered at once.
 */
function ShellGate() {
  const auth = useAuth();
  const router = useRouter();
  const pending = auth.stage === 'loading';
  useEffect(() => {
    if (!pending) return;
    const routes = router.routesById as Record<string, AnyRoute | undefined>;
    for (const match of router.state.matches) {
      const page = routes[match.routeId]?.options.component as PrefetchablePage | undefined;
      void page?.prefetch?.().catch(() => undefined);
    }
  }, [pending, router]);
  if (pending) return <SessionPending />;
  if (auth.stage !== 'authenticated') return <Navigate to="/login" replace />;
  return <AppShell />;
}

/** Everything under the shell requires a completed TOTP sign-in. */
const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'shell',
  beforeLoad: ({ context }) => {
    // Still checking the stored session: ShellGate waits for the answer.
    if (context.auth.stage === 'loading') return;
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router redirects by throwing
    if (context.auth.stage !== 'authenticated') throw redirect({ to: '/login' });
  },
  component: ShellGate,
});

const fallback = (
  <div className="flex flex-col gap-4" aria-busy>
    <Skeleton className="h-8 w-56" />
    <Skeleton className="h-40 w-full" />
    <Skeleton className="h-40 w-full" />
  </div>
);

function lazyPage<T extends Record<string, unknown>>(loader: () => Promise<T>, name: keyof T) {
  const C = lazy(async () => ({ default: (await loader())[name] as React.ComponentType }));
  const Page = () => (
    <Suspense fallback={fallback}>
      <C />
    </Suspense>
  );
  // Not named `preload`: the router would then hold every navigation until the chunk arrives.
  return Object.assign(Page, { prefetch: loader });
}

/**
 * A page only admins may open (the API refuses the others its data). Anyone else opening it by
 * its address is told the page is for admins, instead of seeing the page, its buttons and an
 * error about the database waking up.
 */
function adminOnly(Inner: ComponentType & PrefetchablePage, titleKey: MessageKey) {
  const Guarded = () => {
    const auth = useAuth();
    const { t } = useI18n();
    if (auth.hasRole('admin')) return <Inner />;
    return (
      <Page>
        <PageHeader title={t(titleKey)} />
        <EmptyState title={t('adminOnly_page')} />
      </Page>
    );
  };
  return Object.assign(Guarded, { prefetch: Inner.prefetch });
}

const overviewRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  component: lazyPage(() => import('@/pages/overview'), 'OverviewPage'),
});
const ownersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/owners',
  component: lazyPage(() => import('@/pages/owners'), 'OwnersPage'),
});
const ownerRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/owners/$ownerId',
  component: lazyPage(() => import('@/pages/owner-detail'), 'OwnerDetailPage'),
});
const tenantsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/tenants',
  component: lazyPage(() => import('@/pages/tenants'), 'TenantsPage'),
});
const tenantRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/tenants/$tenantId',
  component: lazyPage(() => import('@/pages/tenant-detail'), 'TenantDetailPage'),
});
const buildingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/buildings',
  component: lazyPage(() => import('@/pages/buildings'), 'BuildingsPage'),
});
const buildingRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/buildings/$buildingId',
  component: lazyPage(() => import('@/pages/building-detail'), 'BuildingDetailPage'),
});
const contractsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/contracts',
  component: lazyPage(() => import('@/pages/contracts'), 'ContractsPage'),
});
const contractNewRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/contracts/new',
  component: lazyPage(() => import('@/pages/contract-new'), 'ContractNewPage'),
});
const contractRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/contracts/$contractId',
  component: lazyPage(() => import('@/pages/contract-detail'), 'ContractDetailPage'),
});
const chequesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cheques',
  component: lazyPage(() => import('@/pages/cheques'), 'ChequesPage'),
});
const bankStatementRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cheques/bank-statement',
  component: lazyPage(() => import('@/pages/bank-statement'), 'BankStatementPage'),
});
const chequeRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/cheques/$chequeId',
  component: lazyPage(() => import('@/pages/cheque-detail'), 'ChequeDetailPage'),
});
const disputesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/disputes',
  component: lazyPage(() => import('@/pages/disputes'), 'DisputesPage'),
});
const disputeRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/disputes/$disputeId',
  component: lazyPage(() => import('@/pages/dispute-detail'), 'DisputeDetailPage'),
});
const expensesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/expenses',
  component: lazyPage(() => import('@/pages/expenses'), 'ExpensesPage'),
});
const expenseNewRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/expenses/new',
  component: lazyPage(() => import('@/pages/expense-new'), 'ExpenseNewPage'),
});
const expenseRulesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/expenses/rules',
  component: lazyPage(() => import('@/pages/expense-rules'), 'ExpenseRulesPage'),
});
const expenseRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/expenses/$expenseId',
  component: lazyPage(() => import('@/pages/expense-detail'), 'ExpenseDetailPage'),
});
const workOrdersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/work-orders',
  component: lazyPage(() => import('@/pages/work-orders'), 'WorkOrdersPage'),
});
const workOrderNewRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/work-orders/new',
  component: lazyPage(() => import('@/pages/work-order-detail'), 'WorkOrderDetailPage'),
});
const workOrderRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/work-orders/$workOrderId',
  component: lazyPage(() => import('@/pages/work-order-detail'), 'WorkOrderDetailPage'),
});
const reportsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/reports',
  component: lazyPage(() => import('@/pages/reports'), 'ReportsPage'),
});
const importRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/import',
  component: lazyPage(() => import('@/pages/import'), 'ImportPage'),
});
const staffRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/staff',
  component: adminOnly(
    lazyPage(() => import('@/pages/staff'), 'StaffPage'),
    'staff_title',
  ),
});
const auditRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/audit',
  component: adminOnly(
    lazyPage(() => import('@/pages/audit'), 'AuditPage'),
    'audit_title',
  ),
});
// Part B's pages (src/v2): declared here so the route tree keeps its typed params.
const calendarRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/calendar',
  component: V2_PAGES.calendar,
});
const unitRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/units/$unitId',
  component: V2_PAGES.unit,
});
const settingsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/settings',
  component: V2_PAGES.settings,
});
const holidaysRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/holidays',
  component: V2_PAGES.holidays,
});
const categoriesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/expense-categories',
  component: V2_PAGES.categories,
});
const vendorsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/vendors',
  component: V2_PAGES.vendors,
});
const budgetsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/budgets',
  component: V2_PAGES.budgets,
});
const messagesRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/messages',
  component: V2_PAGES.messages,
});
const messageThreadRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/messages/$threadId',
  component: V2_PAGES.messageThread,
});
const catchAll = createRoute({
  getParentRoute: () => rootRoute,
  path: '$',
  component: () => <Navigate to="/" />,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  shellRoute.addChildren([
    overviewRoute,
    ownersRoute,
    ownerRoute,
    tenantsRoute,
    tenantRoute,
    buildingsRoute,
    buildingRoute,
    contractsRoute,
    contractNewRoute,
    contractRoute,
    chequesRoute,
    bankStatementRoute,
    chequeRoute,
    disputesRoute,
    disputeRoute,
    expensesRoute,
    expenseNewRoute,
    expenseRulesRoute,
    expenseRoute,
    workOrdersRoute,
    workOrderNewRoute,
    workOrderRoute,
    reportsRoute,
    importRoute,
    staffRoute,
    auditRoute,
    calendarRoute,
    unitRoute,
    settingsRoute,
    holidaysRoute,
    categoriesRoute,
    vendorsRoute,
    budgetsRoute,
    messagesRoute,
    messageThreadRoute,
  ]),
  catchAll,
]);

export const router = createRouter({
  routeTree,
  context: {
    auth: undefined as unknown as AuthState,
    queryClient: undefined as unknown as QueryClient,
  },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
