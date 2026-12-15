import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, Ellipsis, Inbox, type LucideIcon, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { VoiceCapture } from "@/features/capture/voice-capture";
import { CaptureSheet } from "@/features/tasks/capture-sheet";
import { useDraftContext } from "@/features/tasks/use-draft";
import { useHasTriage } from "@/features/triage/use-triage";
import { useTextFieldFocused } from "@/lib/use-phone";
import { BottomSheet } from "./bottom-sheet";
import { ThemeToggle } from "./theme-toggle";
import { Button } from "./ui/button";

const TABS: { name: string; to: string; Icon: LucideIcon }[] = [
  { name: "Week", to: "/", Icon: CalendarDays },
  { name: "Backlog", to: "/backlog", Icon: Inbox },
];

const MORE_LINKS = [
  { name: "Matrix", to: "/matrix" },
  { name: "Triage", to: "/triage" },
  { name: "Archive", to: "/archive" },
  { name: "Settings", to: "/account" },
] as const;

const TAB =
  "relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs text-muted data-[active=true]:font-medium data-[active=true]:text-accent";

/** A small dot: Triage has items. Labelled so the More button says why. */
export function CountDot({ id, inline = false }: { id: string; inline?: boolean }) {
  return (
    <>
      <span
        aria-hidden
        data-testid="triage-dot"
        className={`size-2 rounded-full bg-accent ${inline ? "" : "absolute top-2 right-[calc(50%-1.25rem)]"}`}
      />
      <span id={id} hidden>
        Triage has tasks
      </span>
    </>
  );
}

function Tab({
  icon: Icon,
  active,
  children,
}: {
  icon: LucideIcon;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <Icon className="size-5" strokeWidth={active ? 2 : 1.75} aria-hidden />
      {children}
    </>
  );
}

/**
 * The phone navigation: a bottom tab bar (Week, Backlog, More) and a "+" button
 * that opens the capture sheet. Both step aside while a text field has focus, so the keyboard
 * never meets them.
 */
export function PhoneNav({
  userName,
  userEmail,
  unsent,
  onSignOut,
}: {
  userName?: string;
  userEmail: string;
  /** Tasks not synced yet: signing out would discard them, so it asks first. */
  unsent: number;
  onSignOut: () => void;
}) {
  const pathname =
    useRouterState({ select: (s) => s.location.pathname }).replace(/\/+$/, "") || "/";
  const [sheet, setSheet] = useState<"more" | "capture" | null>(null);
  const typing = useTextFieldFocused();
  const draft = useDraftContext();
  const hasTriage = useHasTriage();
  const inMore = MORE_LINKS.some((link) => link.to === pathname);

  return (
    <>
      {sheet === "more" && (
        <MoreSheet
          userName={userName}
          userEmail={userEmail}
          unsent={unsent}
          onSignOut={() => {
            setSheet(null);
            onSignOut();
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "capture" && <CaptureSheet onClose={() => setSheet(null)} />}
      <VoiceCapture
        hidden={typing || sheet !== null}
        onSalvage={(text) => {
          draft?.setDraft(text);
          setSheet("capture");
        }}
      />
      {!typing && sheet === null && (
        <>
          <Button
            size="icon"
            aria-label="Add task"
            onClick={() => setSheet("capture")}
            className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 size-13 rounded-2xl shadow-lg shadow-foreground/15 md:hidden"
          >
            <Plus className="size-6" />
          </Button>
          <nav
            aria-label="Views"
            className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
          >
            {TABS.map(({ name, to, Icon }) => (
              <Link
                key={name}
                to={to}
                activeOptions={{ exact: true }}
                activeProps={{ "aria-current": "page", "data-active": "true" }}
                className={TAB}
              >
                {({ isActive }) => (
                  <Tab icon={Icon} active={isActive}>
                    {name}
                  </Tab>
                )}
              </Link>
            ))}
            <button
              type="button"
              onClick={() => setSheet("more")}
              data-active={inMore || undefined}
              aria-describedby={hasTriage ? "more-tab-dot" : undefined}
              className={TAB}
            >
              <Tab icon={Ellipsis} active={inMore}>
                More
              </Tab>
              {hasTriage && <CountDot id="more-tab-dot" />}
            </button>
          </nav>
        </>
      )}
    </>
  );
}

function MoreSheet({
  userName,
  userEmail,
  unsent,
  onSignOut,
  onClose,
}: {
  userName?: string;
  userEmail: string;
  unsent: number;
  onSignOut: () => void;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <BottomSheet label="More" onClose={onClose}>
      <p className="text-xs font-medium text-muted">Signed in as</p>
      <p className="wrap-anywhere" title={userEmail}>
        {userName || userEmail}
      </p>
      {MORE_LINKS.map(({ name, to }) => (
        <Button key={name} variant="outline" asChild className="justify-start">
          <Link to={to} onClick={onClose}>
            {name}
          </Link>
        </Button>
      ))}
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted">Theme</span>
        <ThemeToggle />
      </div>
      {confirming ? (
        <div role="alert" className="flex flex-col gap-2 text-sm">
          <p>
            {unsent === 1 ? "1 task has" : `${unsent} tasks have`} not synced yet. Signing out
            discards {unsent === 1 ? "it" : "them"}.
          </p>
          <Button variant="outline" onClick={() => setConfirming(false)}>
            Stay signed in
          </Button>
          <Button variant="outline" onClick={onSignOut}>
            Sign out and discard
          </Button>
        </div>
      ) : (
        <Button variant="outline" onClick={() => (unsent > 0 ? setConfirming(true) : onSignOut())}>
          Sign out
        </Button>
      )}
      <Button variant="ghost" onClick={onClose}>
        Close
      </Button>
    </BottomSheet>
  );
}
