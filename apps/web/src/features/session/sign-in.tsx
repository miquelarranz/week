import { useState } from "react";
import { Button } from "@/components/ui/button";
import { API_URL } from "@/lib/api";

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

export function SignIn({ expired }: { expired: boolean }) {
  const refused = useRefusal();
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
        <a href={`${API_URL}/auth/login`}>Sign in with Google</a>
      </Button>
    </section>
  );
}
