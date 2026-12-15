import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { ChevronRight, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useApi } from "./api/context";
import { AccountMenu } from "./components/account-menu";
import { NoticesProvider } from "./components/page";
import { CountDot, PhoneNav } from "./components/tab-bar";
import { ThemeToggle } from "./components/theme-toggle";
import { Button } from "./components/ui/button";
import { Kbd } from "./components/ui/kbd";
import { SyncStatus } from "./features/offline/sync-status";
import { CaptureQueueProvider, useCaptureQueue } from "./features/offline/use-capture-queue";
import { RolloverNotice } from "./features/rollover/rollover-notice";
import { SignIn } from "./features/session/sign-in";
import { SlowDownNotice } from "./features/session/slow-down-notice";
import { forgetLastSession, SESSION_KEY, useSession } from "./features/session/use-session";
import { useApplyAccountPalette } from "./features/settings/use-palette";
import {
  type GoTarget,
  modKey,
  PRIMARY_VIEW_COUNT,
  VIEW_TARGETS,
} from "./features/shortcuts/shortcut-keys";
import { ShortcutsProvider, useShortcuts } from "./features/shortcuts/use-shortcuts";
import { SpaceSwitcher } from "./features/spaces/space-switcher";
import { SpaceProvider } from "./features/spaces/use-spaces";
import { usePendingDelete } from "./features/tasks/pending-delete";
import { DraftProvider } from "./features/tasks/use-draft";
import { TASKS_KEY } from "./features/tasks/use-tasks";
import { useHasTriage } from "./features/triage/use-triage";
import { useIsPhone } from "./lib/use-phone";

function Brand() {
  return (
    <span className="flex items-center gap-2 text-sm font-semibold tracking-tight">
      <img src="/favicon.svg" alt="" width={18} height={18} className="size-[18px]" />
      Week
    </span>
  );
}

function Shell({
  children,
  account,
  sidebar,
  phone = false,
  phoneHeader,
}: {
  children: React.ReactNode;
  account?: React.ReactNode;
  /** Desktop, signed in: the side navigation. Replaces the header. */
  sidebar?: React.ReactNode;
  /** Phone layout: the theme and account controls live in the More sheet. */
  phone?: boolean;
  /** Phone layout: what sits on the right of the header (the space picker). */
  phoneHeader?: React.ReactNode;
}) {
  if (sidebar && !phone) {
    // Full width, Linear style: each view draws its header bar, body and side panel.
    return (
      <div className="flex min-h-dvh">
        {sidebar}
        <main className="flex min-h-dvh min-w-0 flex-1 flex-col bg-surface">{children}</main>
      </div>
    );
  }
  const content = (
    <main className="flex min-w-0 flex-1 flex-col gap-5 pb-24 md:pb-12">{children}</main>
  );
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl min-w-0 flex-col px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="flex min-h-14 items-center justify-between gap-3 py-2">
        <Brand />
        <div className="flex min-w-0 items-center gap-2">
          {phone && phoneHeader}
          {!phone && account}
          {/* Signed out there is no account menu, so the theme switch stays in the header. */}
          {!phone && !account && <ThemeToggle />}
        </div>
      </header>
      {content}
    </div>
  );
}

const NAV_ITEM =
  "flex min-h-8 items-center gap-2.5 rounded-md px-2 text-sm text-foreground/80 hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent data-[active=true]:bg-hover data-[active=true]:font-medium data-[active=true]:text-foreground";

function NavLink({ target, goMode }: { target: GoTarget; goMode: boolean }) {
  const { name, to, key, Icon } = target;
  return (
    <Link
      to={to}
      activeOptions={{ exact: true }}
      activeProps={{ "aria-current": "page", "data-active": "true" }}
      className={NAV_ITEM}
    >
      <Icon className="size-4 text-muted" aria-hidden />
      <span className="flex-1">{name}</span>
      {goMode && (
        <Kbd aria-hidden data-testid="go-key">
          {key.toUpperCase()}
        </Kbd>
      )}
    </Link>
  );
}

const MORE_OPEN_KEY = "week.nav-more-open";

function readMoreOpen(): boolean {
  try {
    return localStorage.getItem(MORE_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** "More": Matrix, Triage and Archive, expanded in place. The choice persists on the device. */
function MoreNav({ goMode }: { goMode: boolean }) {
  const hidden = VIEW_TARGETS.slice(PRIMARY_VIEW_COUNT);
  const pathname =
    useRouterState({ select: (s) => s.location.pathname }).replace(/\/+$/, "") || "/";
  const onHidden = hidden.some((t) => t.to === pathname);
  const [open, setOpen] = useState(() => readMoreOpen() || onHidden);
  const hasTriage = useHasTriage();

  function persist(next: boolean) {
    setOpen(next);
    try {
      localStorage.setItem(MORE_OPEN_KEY, next ? "1" : "0");
    } catch {
      // Storage unavailable: the choice just does not persist.
    }
  }

  // Landing on (or navigating to) a hidden view opens the group.
  useEffect(() => {
    if (onHidden) setOpen(true);
  }, [onHidden]);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="more-views"
        aria-describedby={hasTriage ? "more-nav-dot" : undefined}
        onClick={() => persist(!open)}
        className={`${NAV_ITEM} w-full text-left`}
      >
        <ChevronRight
          className={`size-4 text-muted transition-transform ${open ? "rotate-90" : ""}`}
          aria-hidden
        />
        <span className="flex-1">More</span>
        {hasTriage && <CountDot id="more-nav-dot" inline />}
      </button>
      {open && (
        <div id="more-views" className="flex flex-col gap-px pl-3">
          {hidden.map((target) => (
            <NavLink key={target.name} target={target} goMode={goMode} />
          ))}
        </div>
      )}
    </>
  );
}

/** Desktop navigation, Linear style: the views, the spaces, then the account at the bottom. */
function Sidebar({ account }: { account: React.ReactNode }) {
  const shortcuts = useShortcuts();
  const goMode = shortcuts?.goMode ?? false;
  return (
    <aside className="sticky top-0 flex h-dvh w-60 shrink-0 flex-col gap-5 border-r border-border bg-subtle px-2.5 py-3">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 pl-2">
          <Brand />
          <ThemeToggle compact />
        </div>
        {shortcuts && (
          <button
            type="button"
            onClick={() => shortcuts.open("palette")}
            aria-keyshortcuts="Meta+K Control+K"
            className="flex h-8 items-center gap-2 rounded-md border border-border bg-surface px-2 text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent coarse:h-11"
          >
            <Search className="size-4" aria-hidden />
            <span className="flex-1 text-left">Search</span>
            <span aria-hidden className="flex gap-0.5">
              <Kbd>{modKey()}</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
        )}
      </div>
      <nav aria-label="Views" className="flex flex-col gap-px">
        {VIEW_TARGETS.slice(0, PRIMARY_VIEW_COUNT).map((target) => (
          <NavLink key={target.name} target={target} goMode={goMode} />
        ))}
        <MoreNav goMode={goMode} />
      </nav>
      <SpaceSwitcher variant="sidebar" />
      <div className="mt-auto">{account}</div>
    </aside>
  );
}

/** Root route component: the session gate, then the signed-in shell around the routed view. */
export function Session() {
  const session = useSession();
  useApplyAccountPalette();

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

  // Shown under the page header of every view (see `Page`), above the content on /capture.
  const notices = (
    <>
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
      {!isCapture && <RolloverNotice />}
    </>
  );

  const account = (
    <AccountMenu
      label={user.name || user.email}
      email={user.email}
      onSignOut={onSignOut}
      placement={isCapture ? "below" : "above"}
    />
  );

  return (
    <SpaceProvider>
      <DraftProvider value={{ draft, setDraft }}>
        <ShortcutsProvider>
          <Shell
            phone={phone && !isCapture}
            account={account}
            sidebar={isCapture ? undefined : <Sidebar account={account} />}
            phoneHeader={<SpaceSwitcher variant="compact" />}
          >
            {isCapture ? (
              <>
                {notices}
                <Outlet />
              </>
            ) : (
              <NoticesProvider value={notices}>
                {phone && (
                  <PhoneNav
                    userName={user.name}
                    userEmail={user.email}
                    unsent={unsent}
                    onSignOut={onSignOut}
                  />
                )}
                <Outlet />
              </NoticesProvider>
            )}
          </Shell>
        </ShortcutsProvider>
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
