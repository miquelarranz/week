import { expect, type Page, test } from "@playwright/test";

// Pixel 7 emulation is a touch device, so `pointer: coarse` matches.
const WIDTHS = [360, 390, 412] as const;
const now = "2026-12-01T10:00:00.000Z";
const LONG = "Renew the passport and book the appointment at the consulate before the holidays";
const UNBROKEN = `https://example.com/${"a".repeat(90)} 🎉🎉🎉`;

function ymd(offset: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

function task(id: string, title: string, extra: Record<string, unknown> = {}) {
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
    ...extra,
  };
}

const tasks = [
  task("t1", "Write report", { status: "in_progress" }),
  task("t2", LONG, { quadrant: "schedule" }),
  task("t3", UNBROKEN, { quadrant: "delegate", plannedDate: ymd(0) }),
  task("t4", LONG, { quadrant: "eliminate", plannedDate: ymd(1) }),
  task("t5", "Done thing", { status: "done" }),
];
const archived = [task("a1", LONG, { archivedAt: now, status: "done" })];

async function mockApi(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { email: "me@example.com" } }),
  );
  await page.route("**/api/rollover/notice", (route) => route.fulfill({ json: { moved: 0 } }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks } }));
  await page.route("**/api/tasks/archived", (route) =>
    route.fulfill({ json: { tasks: archived } }),
  );
  await page.route("**/api/tokens", (route) => route.fulfill({ json: { tokens: [] } }));
}

/** Every visible interactive element, with the box a finger hits (a checkbox's label). */
async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const selector =
      'a[href], button, select, input:not([type="hidden"]), textarea, summary, [role="button"], [role="link"]';
    const small: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const own = el.getBoundingClientRect();
      if (own.width === 0 && own.height === 0) continue;
      const box = el.matches('input[type="checkbox"]')
        ? (el.closest("label") ?? el).getBoundingClientRect()
        : own;
      if (box.width < 43.5 || box.height < 43.5) {
        const name = el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 30);
        small.push(
          `${el.tagName.toLowerCase()} "${name}" ${Math.round(box.width)}x${Math.round(box.height)}`,
        );
      }
    }
    return small;
  });
}

const ROUTES = ["/", "/today", "/week", "/matrix", "/archive", "/account", "/tasks/t2", "/triage"];

for (const width of WIDTHS) {
  test.describe(`${width}px, coarse pointer`, () => {
    test.use({ viewport: { width, height: 800 } });

    for (const path of ROUTES) {
      test(`${path}: every control has a 44px hit area`, async ({ page }) => {
        expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
        await mockApi(page);
        await page.goto(path);
        await expect(page.locator("main h1, main h2").first()).toBeVisible();
        // Let the lists settle before measuring.
        await page.waitForLoadState("networkidle");
        expect(await smallTargets(page)).toEqual([]);
      });
    }

    test("sheets, the offline queue row and the week summary line", async ({ page, context }) => {
      await mockApi(page);
      await page.goto("/matrix?move=t2");
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await smallTargets(page)).toEqual([]);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "More" }).click();
      await expect(page.getByRole("dialog", { name: "More" })).toBeVisible();
      expect(await smallTargets(page)).toEqual([]);
      await page.keyboard.press("Escape");

      await context.setOffline(true);
      await page.getByRole("button", { name: "Add task" }).click();
      await page.getByRole("textbox", { name: "New task" }).fill("Queued while offline");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await page.getByRole("link", { name: "Backlog" }).click();
      await expect(page.getByText("waiting to sync").first()).toBeVisible();
      expect(await smallTargets(page)).toEqual([]);
      await context.setOffline(false);
    });
  });
}

test.describe("390px rows", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("a Backlog row with a long title uses at most two lines and the title opens the detail", async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto("/");
    const title = page.getByRole("button", { name: LONG }).first();
    await expect(title).toBeVisible();
    const lines = await title.evaluate((el) => {
      const text = el.firstElementChild as HTMLElement;
      return Math.round(
        text.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(text).lineHeight),
      );
    });
    expect(lines).toBeLessThanOrEqual(2);
    await title.click();
    await expect(page).toHaveURL(/\/tasks\/t2$/);
  });

  test("the disabled Add button stays readable", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    const add = page.getByRole("button", { name: "Add", exact: true });
    await expect(add).toBeDisabled();
    const ratio = await add.evaluate((el) => {
      const style = getComputedStyle(el);
      const rgb = (v: string) => (v.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = ([r = 0, g = 0, b = 0]: number[]) => {
        const f = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const a = lum(rgb(style.color));
      const b = lum(rgb(style.backgroundColor));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test("Today and Week rows show the quadrant name", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today");
    await expect(page.getByText("Delegate", { exact: true }).first()).toBeVisible();
    await page.goto("/week");
    await expect(page.getByText("Eliminate", { exact: true }).first()).toBeVisible();
  });
});
