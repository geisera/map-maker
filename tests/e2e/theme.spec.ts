import { expect, test } from "@playwright/test";

// Footer colour-theme switch: overrides the system setting, persists across pages and reloads,
// and "System" hands control back to prefers-color-scheme.
const background = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const light = "rgb(245, 242, 234)";
const dark = "rgb(19, 25, 22)";

test("the footer switch overrides, remembers and releases the system theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const themes = page.getByRole("radiogroup", { name: "Colour theme" });
  await expect(themes.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");
  expect(await background(page)).toBe(light);

  await themes.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await background(page)).toBe(dark);

  await page.goto("/gallery");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  expect(await background(page)).toBe(dark);

  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("radio", { name: "Light" }).click();
  await page.reload();
  expect(await background(page)).toBe(light);

  await page.getByRole("radio", { name: "System" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  expect(await background(page)).toBe(dark);
  await page.reload();
  await expect(page.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");
});
