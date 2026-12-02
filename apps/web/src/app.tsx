import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useApi } from "./api/context";
import { ThemeToggle } from "./components/theme-toggle";
import { Button } from "./components/ui/button";
import { Capture } from "./features/capture/capture";
import { SignIn } from "./features/session/sign-in";
import { SESSION_KEY, useSession } from "./features/session/use-session";
import { Backlog } from "./features/tasks/backlog";
import { QuickAdd } from "./features/tasks/quick-add";
import { TaskDetail } from "./features/tasks/task-detail";
import { TASKS_KEY } from "./features/tasks/use-tasks";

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

export function App() {
  const isCapture = window.location.pathname.replace(/\/+$/, "") === "/capture";
  const api = useApi();
  const queryClient = useQueryClient();
  const session = useSession();
  const [openId, setOpenId] = useState<string | null>(null);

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

  async function signOut() {
    await api.logout().catch(() => undefined);
    setOpenId(null);
    queryClient.removeQueries({ queryKey: TASKS_KEY });
    queryClient.setQueryData(SESSION_KEY, null);
  }

  return (
    <Shell
      account={
        <Button variant="ghost" onClick={signOut} className="h-auto px-2 py-1 text-xs">
          Sign out ({session.data.email})
        </Button>
      }
    >
      {isCapture ? (
        <Capture />
      ) : openId ? (
        <TaskDetail id={openId} onClose={() => setOpenId(null)} />
      ) : (
        <>
          <h1 className="text-4xl">Backlog</h1>
          <QuickAdd />
          <Backlog onOpen={setOpenId} />
        </>
      )}
    </Shell>
  );
}
