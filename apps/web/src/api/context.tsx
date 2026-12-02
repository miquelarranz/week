import { createContext, type ReactNode, useContext } from "react";
import type { WeekApi } from "./client";

const ApiContext = createContext<WeekApi | null>(null);

export function ApiProvider({ api, children }: { api: WeekApi; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export function useApi(): WeekApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi needs an ApiProvider");
  return api;
}
