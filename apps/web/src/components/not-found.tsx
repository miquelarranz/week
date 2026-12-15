import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Page } from "./page";

/** Shown for an unknown URL, or a task that does not exist (or is not the user's). */
export function NotFound({
  title = "Page not found",
  message = "There is nothing at this address.",
}: {
  title?: string;
  message?: string;
}) {
  return (
    <Page title={title}>
      <p role="alert" className="text-muted">
        {message}
      </p>
      <div>
        <Button asChild>
          <Link to="/backlog">Go to the backlog</Link>
        </Button>
      </div>
    </Page>
  );
}
