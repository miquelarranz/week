import { expect, test } from "@playwright/test";

const TASK = {
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  position: 0,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  archivedAt: null,
};

test("tasks added offline wait, then sync once each when the network is back", async ({
  page,
  context,
}) => {
  const created: { title: string; key: string | undefined }[] = [];
  const stored: { id: string; title: string }[] = [];
  const byKey = new Map<string, { id: string; title: string }>();
  // Playwright answers routed requests even when the context is offline: cut them like a real
  // network would.
  let offline = false;

  // Registered first, so it runs last (Playwright tries the latest route first).
  await page.route("**/api/auth/me", (route) =>
    offline
      ? route.abort("internetdisconnected")
      : route.fulfill({ json: { email: "me@example.com" } }),
  );
  await page.route("**/api/tasks/rollover-notice", (route) =>
    offline ? route.abort("internetdisconnected") : route.fulfill({ json: { count: 0 } }),
  );
  await page.route("**/api/tasks", (route) => {
    if (offline) return route.abort("internetdisconnected");
    if (route.request().method() !== "POST") {
      return route.fulfill({ json: { tasks: stored.map((t) => ({ ...TASK, ...t })) } });
    }
    const { title } = route.request().postDataJSON() as { title: string };
    const key = route.request().headers()["idempotency-key"];
    created.push({ title, key });
    // Like the API: the same key returns the same task.
    let task = key ? byKey.get(key) : undefined;
    if (!task) {
      task = { id: `t${stored.length + 1}`, title };
      stored.push(task);
      if (key) byKey.set(key, task);
    }
    return route.fulfill({ status: 201, json: { ...TASK, ...task } });
  });

  await page.goto("/backlog");
  // The service worker must control the page, or a reload while offline cannot load the app.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const box = page.getByLabel("New task");
  await expect(box).toBeVisible();

  offline = true;
  await context.setOffline(true);
  await box.fill("Buy milk");
  await box.press("Enter");
  await box.fill("Call the bank");
  await box.press("Enter");

  const waiting = page.getByRole("list", { name: "Waiting to sync" });
  await expect(waiting.getByText("waiting to sync")).toHaveCount(2);
  await expect(page.getByText("2 waiting to sync")).toBeVisible();
  expect(created).toEqual([]);

  // A reload while offline keeps them: they live in IndexedDB.
  await page.reload();
  await expect(page.getByText("2 waiting to sync")).toBeVisible();

  offline = false;
  await context.setOffline(false);
  await expect(page.getByText("Synced")).toBeVisible();
  await expect(waiting).toHaveCount(0);

  expect(created.map((c) => c.title).sort()).toEqual(["Buy milk", "Call the bank"]);
  expect(created.every((c) => typeof c.key === "string" && c.key.length > 0)).toBe(true);
  expect(new Set(created.map((c) => c.key)).size).toBe(2);
  expect(stored).toHaveLength(2);
  await expect(page.getByText("Buy milk")).toBeVisible();
});
