import { Button } from "@/components/ui/button";
import { API_URL } from "@/lib/api";

export function SignIn({ expired }: { expired: boolean }) {
  return (
    <section className="flex flex-col items-start gap-3 pt-16">
      <h1 className="text-5xl">Week</h1>
      {expired ? (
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
