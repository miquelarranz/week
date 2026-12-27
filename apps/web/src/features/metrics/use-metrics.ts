import { useQuery } from "@tanstack/react-query";
import { useApi } from "../../api/context";
import { useSpaces } from "../spaces/use-spaces";

export const METRICS_KEY = ["metrics"] as const;

/** The Metrics page numbers for the selected space (all of them in All), computed by the API. */
export function useMetrics() {
  const api = useApi();
  const { activeId } = useSpaces();
  return useQuery({
    queryKey: [...METRICS_KEY, activeId],
    queryFn: () => api.metrics(activeId ?? undefined),
  });
}
