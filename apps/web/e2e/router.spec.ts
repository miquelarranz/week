import { expect, type Page, test } from "@playwright/test";

const now = "2026-12-01T10:00:00.000Z";
const tasks = [
  {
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
  },
];

async function mockApi(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { email: "me@example.com" } }),
  );
  await page.route("**/api/rollover/notice", (route) => route.fulfill({ json: { moved: 0 } }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks } }));
}

const heading = (page: Page, name: string) => page.getByRole("heading", { name, level: 1 });

test("Back, Forward and refresh move between views", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(heading(page, "Week")).toBeVisible();

  await page.getByRole("link", { name: "Backlog" }).click();
  await expect(heading(page, "Backlog")).toBeVisible();
  await expect(page).toHaveURL(/\/backlog$/);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("link", { name: "Matrix" }).click();
  await expect(heading(page, "Matrix")).toBeVisible();

  await page.goBack();
  await expect(heading(page, "Backlog")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "Week")).toBeVisible();
  await page.goForward();
  await expect(heading(page, "Backlog")).toBeVisible();

  await page.reload();
  await expect(heading(page, "Backlog")).toBeVisible();
});

test("a pasted deep link opens the task, and an unknown one says not found", async ({ page }) => {
  await mockApi(page);
  await page.goto("/tasks/t1");
  await expect(page.getByLabel("Title")).toHaveValue("Write report");

  await page.goto("/tasks/nope");
  await expect(heading(page, "Task not found")).toBeVisible();
  await page.getByRole("link", { name: "Go to the backlog" }).click();
  await expect(heading(page, "Backlog")).toBeVisible();
});

test("Back closes the Move sheet before leaving the view", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("link", { name: "Matrix" }).click();
  await page.getByRole("button", { name: 'Move "Write report"', exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(heading(page, "Matrix")).toBeVisible();
});
