import { registerSW } from "virtual:pwa-register";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ApiProvider } from "./api/context";
import { selectApi } from "./api/select-api";
import { App } from "./app";
import { createQueryClient } from "./features/session/session-expiry";
import "./index.css";

registerSW({ immediate: true });

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

const api = await selectApi();

createRoot(root).render(
  <StrictMode>
    <ApiProvider api={api}>
      <QueryClientProvider client={createQueryClient()}>
        <App />
      </QueryClientProvider>
    </ApiProvider>
  </StrictMode>,
);
