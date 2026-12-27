import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
  redirect,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { NotFound } from "./components/not-found";
import { Page } from "./components/page";
import { ArchiveView } from "./features/archive/archive-view";
import { Capture } from "./features/capture/capture";
import { MatrixView } from "./features/matrix/matrix-view";
import { MetricsView } from "./features/metrics/metrics-view";
import { QueuedTaskList } from "./features/offline/sync-status";
import { WeekView } from "./features/plan/week-view";
import { SettingsView } from "./features/settings/settings-view";
import { Backlog } from "./features/tasks/backlog";
import { QuickAdd } from "./features/tasks/quick-add";
import { TaskDetail } from "./features/tasks/task-detail";
import { TriageView } from "./features/triage/triage-view";
import { Session } from "./shell";

const rootRoute = createRootRoute({ component: Session, notFoundComponent: () => <NotFound /> });

function BacklogPage() {
  const navigate = useNavigate();
  return (
    <Page title="Backlog">
      <QuickAdd />
      <QueuedTaskList />
      <Backlog
        onOpen={(id) => void navigate({ to: "/tasks/$id", params: { id } })}
        onOpenArchive={() => void navigate({ to: "/archive" })}
      />
    </Page>
  );
}

function TaskPage() {
  const { id } = taskRoute.useParams();
  const router = useRouter();
  const navigate = useNavigate();
  // Closing goes back when the previous entry is ours (so Back and Close agree), else home.
  const close = () => {
    if (router.history.canGoBack()) router.history.back();
    else void navigate({ to: "/", replace: true });
  };
  return <TaskDetail id={id} onClose={close} />;
}

const page = <P extends string>(path: P, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

export const matrixRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/matrix",
  component: MatrixView,
  validateSearch: (search: Record<string, unknown>): { move?: string } =>
    typeof search.move === "string" && search.move ? { move: search.move } : {},
});
// ?week=1 is next week, -1 last week; anything else is this week.
const validateWeekSearch = (search: Record<string, unknown>): { week?: number } => {
  const week = Number(search.week);
  return Number.isInteger(week) && week !== 0 && Math.abs(week) <= 520 ? { week } : {};
};
export const weekRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: WeekView,
  validateSearch: validateWeekSearch,
});
// Old links: /week keeps working and lands on Week at /.
const legacyWeekRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/week",
  validateSearch: validateWeekSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/", search, replace: true });
  },
});
export const taskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/tasks/$id",
  component: TaskPage,
});

const routeTree = rootRoute.addChildren([
  weekRoute,
  page("/backlog", BacklogPage),
  page("/triage", () => (
    <Page title="Triage" narrow>
      <TriageView />
    </Page>
  )),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/today",
    beforeLoad: () => {
      throw redirect({ to: "/", replace: true });
    },
  }),
  legacyWeekRoute,
  matrixRoute,
  page("/archive", ArchiveView),
  page("/account", SettingsView),
  page("/metrics", MetricsView),
  page("/capture", Capture),
  taskRoute,
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, history, defaultPreload: false });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
