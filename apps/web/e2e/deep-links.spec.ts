import { expect, type Page, test } from "@playwright/test";

const now = "2026-12-01T10:00:00.000Z";
const TASK = {
  id: "t1",
  title: "Write report",
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  position: 0,
  createdAt: now,
  updatedAt: now,
  archivedAt: null,
};

async function mockApi(page: Page, { signedIn = true } = {}) {
  await page.route("**/api/auth/me", (route) =>
    signedIn
      ? route.fulfill({ json: { email: "me@example.com" } })
      : route.fulfill({ status: 401, json: { error: "unauthorized", message: "sign in" } }),
  );
  await page.route("**/api/rollover/notice", (route) => route.fulfill({ json: { moved: 0 } }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks: [TASK] } }));
  await page.route("**/api/tasks/archived", (route) => route.fulfill({ json: { tasks: [] } }));
}

const heading = (page: Page, name: string) => page.getByRole("heading", { name, level: 1 });

test("a pasted link to a view opens that view in a new tab", async ({ page }) => {
  await mockApi(page);
  await page.goto("/matrix");
  await expect(heading(page, "Matrix")).toBeVisible();
  await expect(page).toHaveURL(/\/matrix$/);

  await page.goto("/capture");
  await expect(heading(page, "Capture")).toBeVisible();
});

test("the app opens on Week, and old /today and /week links land there", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(heading(page, "Week")).toBeVisible();
  for (const old of ["/today", "/week"]) {
    await page.goto(old);
    await expect(heading(page, "Week")).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  }
  await page.goto("/backlog");
  await expect(heading(page, "Backlog")).toBeVisible();
});

test("closing a task opened from a cold link goes to Week", async ({ page }) => {
  await mockApi(page);
  await page.goto("/tasks/t1");
  await page.getByRole("button", { name: /^← back$/i }).click();
  await expect(heading(page, "Week")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("a pasted link to a task opens the task", async ({ page }) => {
  await mockApi(page);
  await page.goto("/tasks/t1");
  await expect(page.getByLabel("Title")).toHaveValue("Write report");
  await expect(page).toHaveURL(/\/tasks\/t1$/);
});

test("an unknown route shows page not found", async ({ page }) => {
  await mockApi(page);
  await page.goto("/no/such/view");
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("signed out, a deep link carries its path to the sign-in", async ({ page }) => {
  await mockApi(page, { signedIn: false });
  await page.goto("/tasks/t1?x=1");
  const link = page.getByRole("link", { name: /sign in with google/i });
  await expect(link).toHaveAttribute("href", "/api/auth/login?return=%2Ftasks%2Ft1%3Fx%3D1");
});

test("the sign-in never carries a link to another site", async ({ page }) => {
  await mockApi(page, { signedIn: false });
  // The router treats this as one path on this site, and the check drops it anyway.
  await page.goto("/%5Cevil.example");
  const href = await page.getByRole("link", { name: /sign in with google/i }).getAttribute("href");
  expect(href).not.toContain("evil.example");
});

test("the manifest keeps links inside the installed app", async ({ page }) => {
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest.scope).toBe("/");
  expect(manifest.start_url).toBe("/");
  expect(manifest.shortcuts).toEqual([expect.objectContaining({ url: "/capture" })]);
});

test("a deep link opens from the cached app shell while offline", async ({ page, context }) => {
  await mockApi(page);
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  const response = await page.goto("/tasks/t1");
  // The shell loads (served by the service worker); the data may not.
  expect(response?.status()).toBe(200);
  await expect(page.locator("#root")).not.toBeEmpty();
  await expect(page).toHaveURL(/\/tasks\/t1$/);
});
