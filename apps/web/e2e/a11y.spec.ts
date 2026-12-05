import { expect, type Page, test } from "@playwright/test";

const now = "2026-12-01T10:00:00.000Z";
const tasks = ["t1", "t2"].map((id, i) => ({
  id,
  title: `Task ${id}`,
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  position: i,
  createdAt: now,
  updatedAt: now,
  archivedAt: null,
}));

async function mockApi(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { email: "me@example.com" } }),
  );
  await page.route("**/api/rollover/notice", (route) => route.fulfill({ json: { moved: 0 } }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks } }));
}

const sheet = (page: Page) => page.getByRole("dialog");
const opener = (page: Page, id = "t1") =>
  page.getByRole("button", { name: `Move "Task ${id}"`, exact: true });

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.goto("/matrix");
  await expect(page.getByRole("heading", { name: "Matrix", level: 1 })).toBeVisible();
});

test("focus moves into the sheet, Tab stays inside, Escape closes and focus returns", async ({
  page,
}) => {
  await opener(page).click();
  await expect(sheet(page)).toBeVisible();
  await expect
    .poll(() => sheet(page).evaluate((el) => el.contains(document.activeElement)))
    .toBe(true);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    await expect
      .poll(() => sheet(page).evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
  }
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Shift+Tab");
    await expect
      .poll(() => sheet(page).evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
});

test("tapping the backdrop closes the sheet and focus returns to the opener", async ({ page }) => {
  await opener(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(sheet(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
});

test("a sheet opened from the keyboard returns focus to the same button", async ({ page }) => {
  await opener(page, "t2").focus();
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener(page, "t2")).toBeFocused();
});

test("two sheets in a row each return focus to their own opener", async ({ page }) => {
  await opener(page, "t1").click();
  await page.keyboard.press("Escape");
  await expect(opener(page, "t1")).toBeFocused();
  await opener(page, "t2").click();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(opener(page, "t2")).toBeFocused();
});

test("the browser Back button closes the sheet first and stays on the view", async ({ page }) => {
  await opener(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/matrix$/);
  await expect(page.getByRole("heading", { name: "Matrix", level: 1 })).toBeVisible();
});

test("a toast arriving while the sheet is open does not steal focus", async ({ page }) => {
  await opener(page).click();
  await expect(sheet(page)).toBeVisible();
  const inSheet = () => sheet(page).evaluate((el) => el.contains(document.activeElement));
  await expect.poll(inSheet).toBe(true);
  // A polite status region appears outside the sheet, as the Undo toast does.
  await page.evaluate(() => {
    const el = document.createElement("div");
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.textContent = "Task deleted.";
    document.body.append(el);
  });
  await expect.poll(inSheet).toBe(true);
  await page.keyboard.press("Escape");
  await expect(opener(page)).toBeFocused();
});

test("with reduced motion requested, nothing transitions or animates", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const durations = await page.evaluate(() => {
    const el = document.querySelector("button") as HTMLElement;
    const s = getComputedStyle(el);
    return [s.transitionDuration, s.animationDuration];
  });
  for (const d of durations) {
    for (const part of d.split(",")) expect(Number.parseFloat(part)).toBeLessThanOrEqual(0.00001);
  }
});
