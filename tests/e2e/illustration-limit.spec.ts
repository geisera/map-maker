import { expect, test } from "@playwright/test";
import { finishedMap, openStudio, resetServices, sql, steer, uploadSketch } from "./support/helpers";

// Daily illustration limits: four a visitor, eight an address, from midnight Eastern.

test.beforeEach(async ({ page }) => { await resetServices(page); await steer(page, { imageDelayMs: 50 }); });

test("a visitor gets four illustrations a day; a failed one is handed back, and at the limit the studio offers ordering", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await page.getByRole("button", { name: "Confirm framing" }).click();
  await page.getByRole("checkbox", { name: "I own or have the rights" }).check();
  await expect(page.getByText("4 of 4 illustrations left today.")).toBeVisible();

  // A job that fails before the image service charges does not count.
  await steer(page, { imageDelayMs: 50, failImages: 1 });
  await page.getByRole("button", { name: "Create my map" }).click();
  await expect(page.locator("main [role=alert]").filter({ hasText: /./ }).first()).toBeVisible();
  await expect(page.getByText("4 of 4 illustrations left today.")).toBeVisible();

  await page.getByRole("button", { name: "Create my map" }).click();
  await expect(finishedMap(page)).toBeVisible();
  await expect(page.getByText("3 of 4 illustrations left today.")).toBeVisible();
  for (const [i, left] of [[2, "2 of 4 illustrations left today."], [3, "1 illustration left today."], [4, null]] as const) {
    await page.getByLabel("What should change?").fill(`Rename the bay, take ${i}.`);
    await page.getByRole("button", { name: "Apply changes" }).click();
    await expect(page.getByLabel("Illustration version").locator("option")).toHaveCount(i);
    if (left) await expect(page.getByText(left)).toBeVisible();
  }
  const limit = page.getByRole("status").filter({ hasText: "You've used today's illustrations" });
  await expect(limit).toContainText("Close to ordering and need more changes?");
  await expect(page.getByRole("button", { name: "Apply changes" })).toBeDisabled();

  // The server refuses a fifth even if the page is bypassed.
  const [project, version] = sql("select project_id || '|' || id from public.map_versions order by created_at desc limit 1").split("|");
  const reply = await page.evaluate(async ([projectId, versionId]) => {
    const body = new FormData();
    body.set("projectId", projectId); body.set("style", "loremaster-ink"); body.set("mode", "edit");
    body.set("rights", "confirmed"); body.set("directions", "More."); body.set("versionId", versionId);
    const response = await fetch("/api/generations", { method: "POST", body });
    return { status: response.status, body: await response.json() };
  }, [project, version]);
  expect(reply.status).toBe(429);
  expect(reply.body).toMatchObject({ code: "illustration_limit" });
  expect(reply.body.error).toContain("You've used today's 4 illustrations.");

  // "Order a print" goes to the order form.
  await limit.getByRole("button", { name: "Order a print" }).click();
  await expect(page.locator("#studio-order")).toBeFocused();
  expect(sql("select count(*) from public.map_illustration_usage where released_at is null")).toBe("4");
  expect(sql("select count(*) from public.map_illustration_usage where released_at is not null")).toBe("1");
});
