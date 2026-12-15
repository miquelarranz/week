import { expect, type Page, test } from "@playwright/test";

const now = "2026-12-01T10:00:00.000Z";
const tasks = [
  {
    id: "t1",
    title: "Call the plumber",
    notes: "",
    quadrant: "do",
    plannedDate: null,
    status: "todo",
    position: 0,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    spaceId: "01900000-0000-7000-8000-0000000000e1",
  },
];

async function mockApi(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { email: "me@example.com" } }),
  );
  await page.route("**/api/rollover/notice", (route) => route.fulfill({ json: { moved: 0 } }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: { tasks } }));
}

const title = (page: Page, name: string) => page.getByRole("heading", { name, level: 1 });

// Keyboard shortcuts are a desktop feature: the sidebar shows the keys.
test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.goto("/backlog");
  await expect(page.getByText("Call the plumber")).toBeVisible();
});

test("G then a key goes to a view, with the keys shown in the sidebar meanwhile", async ({
  page,
}) => {
  await page.keyboard.press("g");
  await expect(
    page.getByRole("navigation", { name: "Views" }).getByText("W", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("w");
  await expect(title(page, "Week")).toBeVisible();
  await page.keyboard.press("g");
  await page.keyboard.press("m");
  await expect(title(page, "Matrix")).toBeVisible();
});

test("Ctrl+K opens the palette, finds a view and a task, Escape closes it", async ({ page }) => {
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("week");
  await page.keyboard.press("Enter");
  await expect(title(page, "Week")).toBeVisible();
  await expect(palette).toBeHidden();

  await page.keyboard.press("Control+k");
  await page.keyboard.type("plumber");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Call the plumber");

  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
});

test("? lists the shortcuts", async ({ page }) => {
  await page.keyboard.press("Shift+?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
});
