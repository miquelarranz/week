import { createBrowserHistory, type RouterHistory, RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import { PendingDeleteProvider } from "./features/tasks/pending-delete";
import { createAppRouter } from "./routes";

/** `history` is for tests (memory history); the app uses the browser's. */
export function App({ history }: { history?: RouterHistory }) {
  const [router] = useState(() => createAppRouter(history ?? createBrowserHistory()));
  return (
    <PendingDeleteProvider>
      <RouterProvider router={router} />
    </PendingDeleteProvider>
  );
}
