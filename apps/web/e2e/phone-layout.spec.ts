import { expect, type Page, test } from "@playwright/test";

const WIDTHS = [320, 360, 390, 412] as const;
const now = "2026-12-01T10:00:00.000Z";
const LONG = "Renew the passport and book the appointment at the consulate before the holidays";
const UNBROKEN = `https://example.com/${"a".repeat(90)}`;

function ymd(offset: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

function task(id: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    title,
    notes: "Some **notes**",
    quadrant: "do",
    plannedDate: null,
    status: "todo",
    position: 0,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    ...extra,
  };
}

const tasks = [
  task("t1", "Write report"),
  task("t2", LONG, { quadrant: "schedule" }),
  task("t3", UNBROKEN, { quadrant: "delegate", plannedDate: ymd(0) }),
  task("t4", LONG, { quadrant: "eliminate", plannedDate: ymd(1) }),
  task("t5", "Done thing", { status: "done" }),
];
const archived = [task("a1", LONG, { archivedAt: now, status: "done" })];

async function mockApi(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { email: "someone.with.a.long.address@example.com" } }),
  );
  await page.route("**/api/rollover/notice", (route) => route.fulfill({ json: { moved: 3 } }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks } }));
  await page.route("**/api/tasks/archived", (route) =>
    route.fulfill({ json: { tasks: archived } }),
  );
  await page.route("**/api/tokens", (route) =>
    route.fulfill({
      json: {
        tokens: [
          {
            id: "k1",
            name: "A token with a rather long descriptive name for the laptop",
            scope: "full",
            createdAt: now,
            lastUsedAt: null,
            revokedAt: null,
          },
        ],
      },
    }),
  );
}

const PATHS = [
  "/",
  "/triage",
  "/today",
  "/week",
  "/matrix",
  "/matrix?move=t2",
  "/archive",
  "/account",
  "/tasks/t2",
  "/capture",
];

async function noOverflow(page: Page, where: string) {
  const [scroll, inner] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    window.innerWidth,
  ]);
  expect(scroll, `${where}: scrollWidth ${scroll} > innerWidth ${inner}`).toBeLessThanOrEqual(
    inner,
  );
}

for (const width of WIDTHS) {
  test.describe(`${width}px wide`, () => {
    test.use({ viewport: { width, height: 740 } });

    for (const path of PATHS) {
      test(`${path} does not scroll sideways`, async ({ page }) => {
        await mockApi(page);
        await page.goto(path);
        await expect(page.locator("main h1, main h2").first()).toBeVisible();
        await noOverflow(page, path);
      });
    }

    test("sheets and the offline state fit", async ({ page, context }) => {
      await mockApi(page);
      await page.goto("/today");
      await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();

      await page.getByRole("button", { name: "More" }).click();
      await expect(page.getByRole("dialog", { name: "More" })).toBeVisible();
      await noOverflow(page, "More sheet");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();

      await page.getByRole("button", { name: "Add task" }).click();
      await expect(page.getByRole("dialog", { name: "Capture a task" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "New task" })).toBeFocused();
      await page.getByRole("textbox", { name: "New task" }).fill(LONG.repeat(2).slice(0, 200));
      await noOverflow(page, "capture sheet");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();

      // Offline: the add is queued and the sheet closes.
      await context.setOffline(true);
      await page.getByRole("button", { name: "Add task" }).click();
      await page.getByRole("textbox", { name: "New task" }).fill("Queued while offline");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.getByText("1 waiting to sync")).toBeVisible();
      await noOverflow(page, "offline queue");
      await context.setOffline(false);
    });

    test("the mic button sits above + with a 44px target and no overflow", async ({ page }) => {
      await mockApi(page);
      await page.goto("/today");
      const mic = page.getByRole("button", { name: "Dictate a task" });
      const plus = page.getByRole("button", { name: "Add task" });
      await expect(mic).toBeVisible();
      const [m, p] = [await mic.boundingBox(), await plus.boundingBox()];
      expect(m && m.width >= 44 && m.height >= 44).toBe(true);
      expect(m && p && m.y + m.height <= p.y).toBe(true);
      expect(m && m.x >= 0 && m.x + m.width <= width).toBe(true);
      await noOverflow(page, "mic button");
    });

    test("the Undo toast sits inside the viewport", async ({ page }) => {
      await mockApi(page);
      await page.goto("/tasks/t2");
      await page.getByRole("button", { name: "Delete" }).click();
      const toast = page.getByRole("status").filter({ hasText: "Task deleted." });
      await expect(toast).toBeVisible();
      const box = await toast.boundingBox();
      const height = page.viewportSize()?.height ?? 0;
      expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);
      expect(box && box.y + box.height <= height).toBe(true);
      await noOverflow(page, "undo toast");
    });
  });
}

test.describe("landscape", () => {
  test.use({ viewport: { width: 740, height: 360 } });
  test("Today and the capture sheet fit", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today");
    await noOverflow(page, "landscape today");
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("textbox", { name: "New task" })).toBeInViewport();
    await noOverflow(page, "landscape sheet");
  });
});

test.describe("navigation", () => {
  test.use({ viewport: { width: 390, height: 740 } });

  test("tab bar links, More entries and Back all work", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    const tabs = page.getByRole("navigation", { name: "Views" });
    await expect(tabs.getByRole("link")).toHaveCount(4);
    const box = await tabs.boundingBox();
    expect(box && box.y + box.height).toBeCloseTo(740, 0);
    for (const link of await tabs.getByRole("link").all()) {
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }

    await tabs.getByRole("link", { name: "Week" }).click();
    await expect(page).toHaveURL(/\/week$/);
    await expect(tabs.getByRole("link", { name: "Week" })).toHaveAttribute("aria-current", "page");

    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "More" }).getByRole("link", { name: "Archive" }).click();
    await expect(page).toHaveURL(/\/archive$/);
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/week$/);
  });
});

test("desktop keeps the top nav and has no tab bar", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await mockApi(page);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Views" });
  await expect(nav.getByRole("link")).toHaveCount(7);
  await expect(page.getByRole("button", { name: "Add task" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More" })).toHaveCount(0);
});
