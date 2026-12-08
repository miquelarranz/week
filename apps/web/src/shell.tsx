import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useApi } from "./api/context";
import { DevPalettePicker } from "./components/dev-palette-picker";
import { PhoneNav } from "./components/tab-bar";
import { ThemeToggle } from "./components/theme-toggle";
import { Button } from "./components/ui/button";
import { SyncStatus } from "./features/offline/sync-status";
import { CaptureQueueProvider, useCaptureQueue } from "./features/offline/use-capture-queue";
import { RolloverNotice } from "./features/rollover/rollover-notice";
import { SignIn } from "./features/session/sign-in";
import { SlowDownNotice } from "./features/session/slow-down-notice";
import { forgetLastSession, SESSION_KEY, useSession } from "./features/session/use-session";
import { SpaceSwitcher } from "./features/spaces/space-switcher";
import { SpaceProvider } from "./features/spaces/use-spaces";
import { usePendingDelete } from "./features/tasks/pending-delete";
import { DraftProvider } from "./features/tasks/use-draft";
import { TASKS_KEY } from "./features/tasks/use-tasks";
import { useIsPhone } from "./lib/use-phone";

function Shell({
  children,
  account,
  phone = false,
}: {
  children: React.ReactNode;
  account?: React.ReactNode;
  /** Phone layout: the theme and account controls live in the More sheet. */
  phone?: boolean;
}) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl min-w-0 flex-col px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="flex items-center justify-between py-4">
        <span className="text-xs font-medium text-muted">Planner</span>
        <div className="flex items-center gap-2">
          {!phone && account}
          {!phone && <DevPalettePicker />}
          {!phone && <ThemeToggle />}
        </div>
      </header>
      <main className="flex min-w-0 flex-1 flex-col gap-6 pb-24">{children}</main>
    </div>
  );
}

const VIEWS = [
  { name: "Backlog", to: "/" },
  { name: "Triage", to: "/triage" },
  { name: "Today", to: "/today" },
  { name: "Week", to: "/week" },
  { name: "Matrix", to: "/matrix" },
  { name: "Archive", to: "/archive" },
  { name: "Settings", to: "/account" },
] as const;

/** Root route component: the session gate, then the signed-in shell around the routed view. */
export function Session() {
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
  const isCapture =
    useRouterState({ select: (s) => s.location.pathname }).replace(/\/+$/, "") === "/capture";
  const [draft, setDraft] = useState("");
  const api = useApi();
  const queryClient = useQueryClient();
  const queue = useCaptureQueue();
  const router = useRouter();
  const phone = useIsPhone();
  useFocusHeading();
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
    setDraft("");
    void router.navigate({ to: "/", replace: true });
    queryClient.removeQueries({ queryKey: TASKS_KEY });
    queryClient.setQueryData(SESSION_KEY, null);
  }

  // Tasks still waiting (or rejected) would be lost: ask first.
  const unsent = queue.entries.length;
  const onSignOut = () => (unsent > 0 ? setConfirmSignOut(true) : void signOut());

  return (
    <SpaceProvider>
      <DraftProvider value={{ draft, setDraft }}>
        <Shell
          phone={phone && !isCapture}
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
          {confirmSignOut && !phone && (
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
            <Outlet />
          ) : (
            <>
              {phone ? (
                <PhoneNav
                  userName={user.name}
                  userEmail={user.email}
                  unsent={unsent}
                  onSignOut={onSignOut}
                />
              ) : (
                <nav aria-label="Views" className="flex flex-wrap gap-2">
                  {VIEWS.map(({ name, to }) => (
                    <Button key={name} variant="outline" asChild>
                      <Link
                        to={to}
                        activeOptions={{ exact: true }}
                        activeProps={{ "aria-current": "page", "data-active": "true" }}
                        className="data-[active=true]:bg-accent data-[active=true]:text-accent-foreground"
                      >
                        {name}
                      </Link>
                    </Button>
                  ))}
                </nav>
              )}
              <SpaceSwitcher />
              <RolloverNotice />
              <Outlet />
            </>
          )}
        </Shell>
      </DraftProvider>
    </SpaceProvider>
  );
}

/**
 * Screen readers do not hear a client-side route change, so move focus to the page heading
 * after one (not on the first load). The heading can render later than the route (data
 * loading), so watch the page until it appears.
 */
function useFocusHeading() {
  // resolvedLocation updates once the new route has rendered, so the old heading is gone.
  const pathname = useRouterState({ select: (s) => s.resolvedLocation?.pathname });
  const previous = useRef(pathname);
  useEffect(() => {
    if (!pathname || previous.current === pathname) return;
    previous.current = pathname;
    const focus = () => {
      const heading = document.querySelector<HTMLElement>("main h1");
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: false });
      return true;
    };
    if (focus()) return;
    const main = document.querySelector("main");
    if (!main) return;
    const observer = new MutationObserver(() => {
      if (focus()) observer.disconnect();
    });
    observer.observe(main, { childList: true, subtree: true });
    const stop = setTimeout(() => observer.disconnect(), 3000);
    return () => {
      observer.disconnect();
      clearTimeout(stop);
    };
  }, [pathname]);
}
