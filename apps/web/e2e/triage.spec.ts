import { expect, type Page, test } from "@playwright/test";

type TaskRow = {
  id: string;
  title: string;
  notes: string;
  quadrant: string;
  plannedDate: string | null;
  status: string;
  position: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

function row(id: string, title: string): TaskRow {
  const now = "2026-12-01T10:00:00.000Z";
  return {
    id,
    title,
    notes: "",
    quadrant: "do",
    plannedDate: null,
    status: "todo",
    position: 0,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
  };
}

/** Triage lives in the More sheet on a phone (the e2e profile) and in the top nav on desktop. */
async function openTriage(page: Page) {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog", { name: "More" }).getByRole("link", { name: "Triage" }).click();
}

/** Fakes the API under `vite preview`: a signed-in session and an in-memory task list. */
async function mockApi(page: Page, tasks: TaskRow[], opts: { failPlan?: () => boolean } = {}) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { email: "me@example.com" } }),
  );
  await page.route("**/api/rollover/notice", (route) => route.fulfill({ json: { moved: 0 } }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks } }));
  await page.route("**/api/tasks/*/quadrant", async (route) => {
    const id = route.request().url().split("/").at(-2);
    const task = tasks.find((t) => t.id === id);
    if (!task)
      return route.fulfill({ status: 404, json: { error: "not_found", message: "no task" } });
    task.quadrant = route.request().postDataJSON().quadrant;
    return route.fulfill({ json: task });
  });
  await page.route("**/api/tasks/*/planned-date", async (route) => {
    if (opts.failPlan?.()) {
      return route.fulfill({
        status: 503,
        json: { error: "unavailable", message: "the database is unavailable" },
      });
    }
    const id = route.request().url().split("/").at(-2);
    const task = tasks.find((t) => t.id === id);
    if (!task)
      return route.fulfill({ status: 404, json: { error: "not_found", message: "no task" } });
    task.plannedDate = route.request().postDataJSON().plannedDate;
    return route.fulfill({ json: task });
  });
}

test("triages a backlog: place, skip, retry after a failed move", async ({ page }) => {
  const tasks = [
    row("11111111-1111-4111-8111-111111111111", "Pay rent"),
    row("22222222-2222-4222-8222-222222222222", "Call mum"),
    row("33333333-3333-4333-8333-333333333333", "Tidy desk"),
  ];
  let failNext = true;
  await mockApi(page, tasks, {
    failPlan: () => {
      // Fail only the second task's first attempt.
      const second = tasks[1];
      if (second?.quadrant === "schedule" && failNext) {
        failNext = false;
        return true;
      }
      return false;
    },
  });
  await page.goto("/");
  await openTriage(page);

  await expect(page.getByText("Task 1 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Do", exact: true }).click();
  await page.getByRole("button", { name: /^Today,/ }).click();

  await expect(page.getByText("Task 2 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Schedule" }).click();
  await page.getByRole("button", { name: /^Today,/ }).click();
  await expect(page.getByRole("alert")).toContainText("the database is unavailable");
  await expect(page.getByText("Task 2 of 3")).toBeVisible();
  await page.getByRole("button", { name: /^Today,/ }).click();

  await expect(page.getByText("Task 3 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();

  await expect(page.getByText("All done: 2 placed, 1 skipped.")).toBeVisible();
  expect(tasks.map((t) => t.plannedDate !== null)).toEqual([true, true, false]);
  expect(tasks[1]?.quadrant).toBe("schedule");
});

test("shows the welcome state to a user with no tasks", async ({ page }) => {
  await mockApi(page, []);
  await page.goto("/");
  await openTriage(page);
  await expect(page.getByRole("heading", { name: /welcome to week/i })).toBeVisible();
});

test("shows the empty state when nothing is left in the backlog", async ({ page }) => {
  await mockApi(page, [{ ...row("a", "Planned"), plannedDate: "2099-01-01" }]);
  await page.goto("/");
  await openTriage(page);
  await expect(page.getByText(/nothing to triage/i)).toBeVisible();
});
