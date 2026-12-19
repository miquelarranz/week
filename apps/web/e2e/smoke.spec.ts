import { expect, test } from "@playwright/test";

test("shell loads, is installable, and the theme choice persists", async ({ page }) => {
  // No API runs under `vite preview`: answer the session check as signed out.
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 401, json: { error: "unauthorized", message: "sign in required" } }),
  );
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");

  await expect(page).toHaveTitle("Week");
  await expect(page.getByRole("heading", { name: "Week" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();

  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ name: "Week", display: "standalone" });

  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("says so when the API is unreachable", async ({ page }) => {
  await page.route("**/api/auth/me", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("could not reach the server");
});
