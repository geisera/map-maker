import { expect, test } from "@playwright/test";
import { openStudio, resetServices, sql, uploadSketch } from "./support/helpers";

test.beforeEach(async ({ page }) => { await resetServices(page); });

test("the policy pages name the business and state that sales are final", async ({ page }) => {
  await page.goto("/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Terms of service" })).toBeVisible();
  await expect(page.getByText("Worldbuilder Maps is a trade name of Metanomic Automated Systems LLC").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "All sales are final" })).toBeVisible();
  await page.getByRole("navigation", { name: "Help and policies" }).getByRole("link", { name: "Shipping" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Shipping" })).toBeVisible();
  await page.goto("/privacy");
  await expect(page.getByText("deleted 30 days after they were last changed")).toBeVisible();
  await page.goto("/refunds");
  await expect(page.getByText("all sales are final", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("TODO")).toHaveCount(0);
});

test("the daily job deletes drafts unchanged for 30 days, with their images, and keeps recent ones", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  const id = sql("select id from public.map_projects order by created_at desc limit 1");
  const key = sql(`select object_key from public.map_assets where project_id = '${id}' limit 1`);
  const recent = sql("select count(*) from public.map_projects where updated_at > now() - interval '30 days'");
  sql(`update public.map_projects set updated_at = now() - interval '31 days' where id = '${id}'`);

  const sweep = await page.request.get("/api/cron/fulfilment", { headers: { authorization: "Bearer cron-e2e" } });
  expect((await sweep.json()).purgedImages).toBeGreaterThanOrEqual(1);
  expect(sql(`select count(*) from public.map_projects where id = '${id}'`)).toBe("0");
  expect(sql(`select count(*) from public.map_assets where object_key = '${key}'`)).toBe("0");
  expect(Number(sql("select count(*) from public.map_projects where updated_at > now() - interval '30 days'"))).toBe(Number(recent) - 1);
  // The browser's draft is gone.
  expect((await (await page.request.get("/api/projects")).json()).draft).toBeNull();
});
