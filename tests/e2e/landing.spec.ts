import { expect, test } from "@playwright/test";

// The homepage comparer's divider sweeps by itself until someone uses it.

const divider = "Compare sketch and illustration";

test("the comparison divider moves until the visitor takes it, then stays where they put it", async ({ page }) => {
  await page.goto("/");
  const slider = page.getByRole("slider", { name: divider });
  const first = Number(await slider.inputValue());
  await expect.poll(async () => Number(await slider.inputValue()), { timeout: 4000 }).not.toBe(first);

  await slider.focus();
  const held = await slider.inputValue();
  await page.waitForTimeout(1200);
  expect(await slider.inputValue()).toBe(held);
  await slider.press("End");
  await expect(slider).toHaveValue("100");
  await page.waitForTimeout(800);
  await expect(slider).toHaveValue("100");
});

test("with reduced motion the divider stays still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const slider = page.getByRole("slider", { name: divider });
  await expect(slider).toHaveValue("45");
  await page.waitForTimeout(1500);
  await expect(slider).toHaveValue("45");
});
