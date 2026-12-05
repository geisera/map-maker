import { expect, test } from "@playwright/test";
import { openStudio, resetServices, uploadSketch } from "./support/helpers";

// Security headers on every response, and pages that still work under the content security policy.

test("pages and API responses carry the security headers, and other sites cannot frame them", async ({ page }) => {
  for (const path of ["/", "/create", "/admin", "/account", "/api/prices"]) {
    const headers = (await page.request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], path).toContain("object-src 'none'");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"], path).toContain("camera=()");
    expect(headers["cross-origin-opener-policy"], path).toBe("same-origin");
  }
  // A page from another origin that frames the admin gets nothing.
  await page.setContent(`<iframe id="frame" src="${new URL("/admin", test.info().project.use.baseURL)}"></iframe>`);
  const frame = page.frameLocator("#frame");
  await expect(frame.getByLabel("Admin password")).toHaveCount(0, { timeout: 3000 });
});

test("the site runs under the policy: no blocked scripts, styles or images", async ({ page }) => {
  await resetServices(page);
  const blocked: string[] = [];
  page.on("console", message => { if (/Content Security Policy|Refused to/i.test(message.text())) blocked.push(message.text()); });
  page.on("pageerror", error => blocked.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The theme switch's script runs (it sets the theme before paint).
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await openStudio(page);
  await uploadSketch(page);
  await expect(page.getByLabel("Sketch to crop")).toBeVisible();
  await page.goto("/account");
  await page.goto("/privacy");
  await page.goto("/gallery");
  expect(blocked).toEqual([]);
});
