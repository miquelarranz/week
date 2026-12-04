import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useApi } from "./api/context";
import { ThemeToggle } from "./components/theme-toggle";
import { Button } from "./components/ui/button";
import { ArchiveView } from "./features/archive/archive-view";
import { Capture } from "./features/capture/capture";
import { MatrixView } from "./features/matrix/matrix-view";
import { QueuedTaskList, SyncStatus } from "./features/offline/sync-status";
import { CaptureQueueProvider, useCaptureQueue } from "./features/offline/use-capture-queue";
import { TodayView } from "./features/plan/today-view";
import { WeekView } from "./features/plan/week-view";
import { RolloverNotice } from "./features/rollover/rollover-notice";
import { SignIn } from "./features/session/sign-in";
import { SlowDownNotice } from "./features/session/slow-down-notice";
import { forgetLastSession, SESSION_KEY, useSession } from "./features/session/use-session";
import { SettingsView } from "./features/settings/settings-view";
import { Backlog } from "./features/tasks/backlog";
import { PendingDeleteProvider, usePendingDelete } from "./features/tasks/pending-delete";
import { QuickAdd } from "./features/tasks/quick-add";
import { TaskDetail } from "./features/tasks/task-detail";
import { TASKS_KEY } from "./features/tasks/use-tasks";
import { TriageView } from "./features/triage/triage-view";

function Shell({ children, account }: { children: React.ReactNode; account?: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="flex items-center justify-between py-4">
        <span className="font-mono text-xs tracking-widest text-muted uppercase">Planner</span>
        <div className="flex items-center gap-2">
          {account}
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 flex-col gap-6 pb-24">{children}</main>
    </div>
  );
}

const VIEWS = ["Backlog", "Triage", "Today", "Week", "Matrix", "Archive", "Settings"] as const;

export function App() {
  return (
    <PendingDeleteProvider>
      <Session />
    </PendingDeleteProvider>
  );
}

function Session() {
  const session = useSession();

  if (session.isPending) {
    return (
      <Shell>
        <p className="text-muted">Loading…</p>
      </Shell>
    );
  }
  if (session.isError) {
    return (
      <Shell>
        <p role="alert" className="text-danger">
          Can't load your session: {session.error.message}
        </p>
        <div>
          <Button onClick={() => session.refetch()}>Try again</Button>
        </div>
      </Shell>
    );
  }
  if (!session.data) {
    return (
      <Shell>
        <SignIn expired={session.expired} />
      </Shell>
    );
  }
  // The offline queue belongs to this account: a different user starts with an empty one.
  return (
    <CaptureQueueProvider userKey={session.data.email}>
      <SignedIn user={session.data} />
    </CaptureQueueProvider>
  );
}

function SignedIn({ user }: { user: { email: string; name?: string } }) {
  const pending = usePendingDelete();
  const isCapture = window.location.pathname.replace(/\/+$/, "") === "/capture";
  const [view, setView] = useState<(typeof VIEWS)[number]>("Backlog");
  const api = useApi();
  const queryClient = useQueryClient();
  const queue = useCaptureQueue();
  const [openId, setOpenId] = useState<string | null>(null);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  async function signOut() {
    setSignOutError(null);
    setConfirmSignOut(false);
    await pending.flush();
    try {
      await api.logout();
    } catch (err) {
      setSignOutError(err instanceof Error ? err.message : "request failed");
      return;
    }
    // Signed out: the queue goes with the session, so the next user never sees or sends it.
    await queue.clear();
    forgetLastSession();
    setOpenId(null);
    queryClient.removeQueries({ queryKey: TASKS_KEY });
    queryClient.setQueryData(SESSION_KEY, null);
  }

  // Tasks still waiting (or rejected) would be lost: ask first.
  const unsent = queue.entries.length;
  const onSignOut = () => (unsent > 0 ? setConfirmSignOut(true) : void signOut());

  return (
    <Shell
      account={
        <div className="flex items-center gap-1">
          <span className="text-xs text-muted" title={user.email}>
            {user.name || user.email}
          </span>
          <Button variant="ghost" onClick={onSignOut} className="h-auto px-2 py-1 text-xs">
            Sign out
          </Button>
        </div>
      }
    >
      <SlowDownNotice />
      {confirmSignOut && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm">
          <p>
            {unsent === 1 ? "1 task has" : `${unsent} tasks have`} not synced yet. Signing out
            discards {unsent === 1 ? "it" : "them"}.
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setConfirmSignOut(false)}>
              Stay signed in
            </Button>
            <Button variant="outline" onClick={() => void signOut()}>
              Sign out and discard
            </Button>
          </div>
        </div>
      )}
      <SyncStatus />
      {signOutError && (
        <p role="alert" className="text-sm text-danger">
          Could not sign out: {signOutError}. You are still signed in.
        </p>
      )}
      {isCapture ? (
        <Capture />
      ) : openId ? (
        <TaskDetail id={openId} onClose={() => setOpenId(null)} />
      ) : (
        <>
          <nav aria-label="Views" className="flex gap-2">
            {VIEWS.map((name) => (
              <Button
                key={name}
                variant={view === name ? "default" : "outline"}
                aria-current={view === name ? "page" : undefined}
                onClick={() => setView(name)}
              >
                {name}
              </Button>
            ))}
          </nav>
          <RolloverNotice />
          {view === "Triage" && <TriageView />}
          {view === "Today" && <TodayView />}
          {view === "Week" && <WeekView />}
          {view === "Matrix" && <MatrixView />}
          {view === "Archive" && <ArchiveView />}
          {view === "Settings" && <SettingsView />}
          {view === "Backlog" && (
            <>
              <h1 className="text-4xl">Backlog</h1>
              <QuickAdd />
              <QueuedTaskList />
              <Backlog onOpen={setOpenId} onOpenArchive={() => setView("Archive")} />
            </>
          )}
        </>
      )}
    </Shell>
  );
}
