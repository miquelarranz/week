import { expect, test } from "@playwright/test";

test("captures a task by text on /capture", async ({ page }) => {
  const created: unknown[] = [];
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { email: "me@example.com" } }),
  );
  await page.route("**/api/tasks", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      created.push(body);
      return route.fulfill({
        status: 201,
        json: {
          id: "t1",
          notes: "",
          quadrant: "do",
          plannedDate: null,
          status: "todo",
          position: 0,
          createdAt: "2026-12-01T10:00:00.000Z",
          updatedAt: "2026-12-01T10:00:00.000Z",
          archivedAt: null,
          ...body,
        },
      });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/capture");
  await expect(page.getByRole("heading", { name: "Capture" })).toBeVisible();
  await page.getByLabel("Or type it").fill("Book dentist");
  await page.getByRole("button", { name: "Add" }).click();

  await expect(page.getByText("Added to the backlog: Book dentist")).toBeVisible();
  expect(created).toEqual([{ title: "Book dentist" }]);
});

test("the manifest has a capture shortcut", async ({ page }) => {
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest.shortcuts).toEqual([expect.objectContaining({ url: "/capture" })]);
});
