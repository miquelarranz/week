import { useRouterState } from "@tanstack/react-router";
import { safeReturnPath } from "@week/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { API_URL } from "@/lib/api";
import { Landing } from "./landing";

/** The API sends a refused Google account back as `/?signin=not_allowed`. Read it once, then clean the URL. */
function useRefusal() {
  const [refused] = useState(
    () => new URLSearchParams(window.location.search).get("signin") === "not_allowed",
  );
  if (refused) {
    const url = new URL(window.location.href);
    url.searchParams.delete("signin");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }
  return refused;
}

/**
 * The sign-in link. A deep link (anything but the default view) is sent along as `return`, so the
 * server brings the user back to it. Checked here and again on the server; an unsafe path is dropped.
 */
export function loginHref(path: string): string {
  const target = safeReturnPath(path);
  const base = `${API_URL}/auth/login`;
  return target && target !== "/" ? `${base}?return=${encodeURIComponent(target)}` : base;
}

export function SignIn({ expired }: { expired: boolean }) {
  const refused = useRefusal();
  const here = useRouterState({ select: (s) => `${s.location.pathname}${s.location.searchStr}` });
  // The public landing page is the default view of a plain visit. A refusal, an expired session
  // or a deep link keeps the short sign-in screen (deep links carry their path through login).
  if (!refused && !expired && here === "/") return <Landing signInHref={loginHref(here)} />;
  return (
    <section className="flex flex-col items-start gap-3 pt-16">
      <h1 className="text-5xl">Week</h1>
      {refused ? (
        <p role="alert" className="text-danger">
          This Google account is not on the allowlist, so it cannot sign in. Ask the person who runs
          this planner to add your email, or sign in with another account.
        </p>
      ) : expired ? (
        <p role="alert" className="text-danger">
          Your session expired. Sign in again.
        </p>
      ) : (
        <p className="text-muted">Sign in to see your backlog.</p>
      )}
      <Button asChild>
        <a href={loginHref(here)}>Sign in with Google</a>
      </Button>
    </section>
  );
}
