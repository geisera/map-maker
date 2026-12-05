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

test("the homepage sections come in order and every call to action is the same button to the upload step", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const headings = await main.getByRole("heading", { level: 2 }).allTextContents();
  expect(headings).toEqual(["Explore the map styles", "From sketch to map", "A world you made, hanging where you can see it.",
    "Before you start", "Your hand-drawn world, illustrated."]);
  await expect(main.getByText("From your notebook to your wall")).toBeVisible();

  const buttons = main.getByRole("link", { name: /^Illustrate my sketch/ });
  await expect(buttons).toHaveCount(4);
  expect(await buttons.allTextContents()).toEqual(["Illustrate my sketch →", "Illustrate my sketch →", "Illustrate my sketch for print →", "Illustrate my sketch →"]);
  const looks = await buttons.evaluateAll(links => links.map(link => {
    const style = getComputedStyle(link);
    return [link.getAttribute("href"), link.className, style.backgroundColor, style.color, style.borderRadius, style.height, style.fontSize].join("|");
  }));
  expect(new Set(looks).size).toBe(1);
  expect(looks[0]).toMatch(/^\/create\|/);
  // No label wraps onto a second line.
  for (const height of await buttons.evaluateAll(links => links.map(link => link.getBoundingClientRect().height))) expect(height).toBeLessThan(56);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Under the hero button, and See examples as a plain link to the gallery.
  await expect(main.getByText("Upload a photo or scan to start.")).toBeVisible();
  await expect(main.getByRole("link", { name: "See examples" })).toHaveAttribute("href", "/gallery");

  await buttons.nth(2).click();
  await page.waitForURL("**/create");
  await expect(page.getByRole("button", { name: "Upload sketch" })).toBeVisible();
});
