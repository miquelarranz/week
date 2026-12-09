import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { NotFound } from "./components/not-found";
import { ArchiveView } from "./features/archive/archive-view";
import { Capture } from "./features/capture/capture";
import { MatrixView } from "./features/matrix/matrix-view";
import { QueuedTaskList } from "./features/offline/sync-status";
import { TodayView } from "./features/plan/today-view";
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
    <>
      <h1 className="text-2xl tracking-tight">Backlog</h1>
      <QuickAdd />
      <QueuedTaskList />
      <Backlog
        onOpen={(id) => void navigate({ to: "/tasks/$id", params: { id } })}
        onOpenArchive={() => void navigate({ to: "/archive" })}
      />
    </>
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
export const taskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/tasks/$id",
  component: TaskPage,
});

const routeTree = rootRoute.addChildren([
  page("/", BacklogPage),
  page("/triage", TriageView),
  page("/today", TodayView),
  page("/week", WeekView),
  matrixRoute,
  page("/archive", ArchiveView),
  page("/account", SettingsView),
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
