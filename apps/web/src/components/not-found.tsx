import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

/** Shown for an unknown URL, or a task that does not exist (or is not the user's). */
export function NotFound({
  title = "Page not found",
  message = "There is nothing at this address.",
}: {
  title?: string;
  message?: string;
}) {
  return (
    <section className="flex flex-col items-start gap-3">
      <h1 className="text-2xl tracking-tight">{title}</h1>
      <p role="alert" className="text-muted">
        {message}
      </p>
      <Button asChild>
        <Link to="/">Go to the backlog</Link>
      </Button>
    </section>
  );
}
