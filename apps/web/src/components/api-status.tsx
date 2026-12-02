import { useQuery } from "@tanstack/react-query";
import { checkApiHealth } from "@/lib/api";

export function ApiStatus() {
  const { isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ["api-health"],
    queryFn: ({ signal }) => checkApiHealth(signal),
  });

  if (isError) {
    return (
      <p role="alert" className="font-mono text-xs text-danger">
        Can't reach the server. Check your connection and{" "}
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="underline underline-offset-2"
        >
          try again
        </button>
        .
      </p>
    );
  }

  return <p className="font-mono text-xs text-muted">{isPending ? "Connecting…" : "Connected"}</p>;
}
