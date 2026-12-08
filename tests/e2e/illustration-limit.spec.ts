import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { finishedMap, openStudio, resetServices, sql, steer, uploadSketch } from "./support/helpers";

// Daily illustration limits: four a visitor, eight an address, from midnight Eastern.

test.beforeEach(async ({ page }) => { await resetServices(page); await steer(page, { imageDelayMs: 50 }); });

test("a visitor gets four illustrations a day; a failed one is handed back, and at the limit the studio offers ordering", async ({ page }) => {
  await openStudio(page);
  await uploadSketch(page);
  await page.getByRole("button", { name: "Confirm framing" }).click();
  await page.getByRole("button", { name: "Next: Create" }).click();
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
  // The place-names check is part of ordering a print (the Order step), and opens the order form.
  await page.getByRole("button", { name: "Next: Order a print" }).click();
  const order = page.getByRole("region", { name: "Order a print" });
  await expect(order.getByText("Ordering opens once you've checked them.")).toBeVisible();
  await expect(order.getByRole("group", { name: "Format" })).toHaveCount(0);
  await order.getByRole("checkbox", { name: "I checked the place names" }).check();
  await expect(order.getByText("Ordering opens once you've checked them.")).toHaveCount(0);
  await expect(order.getByRole("group", { name: "Format" })).toBeVisible();
  await page.getByRole("navigation", { name: "Creation steps" }).getByRole("button", { name: /^Create,/ }).click();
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
  await expect(page.getByRole("region", { name: "Order a print" })).toBeVisible();
  await expect(page.getByLabel("What should change?")).toBeHidden();
  expect(sql("select count(*) from public.map_illustration_usage where released_at is null")).toBe("4");
  expect(sql("select count(*) from public.map_illustration_usage where released_at is not null")).toBe("1");
});

async function latestCode(page: Page, email: string) {
  let code = "";
  await expect.poll(async () => {
    const emails = await (await page.request.get(`${servicesUrl}/__resend/emails`)).json() as { to: string[]; subject: string }[];
    code = emails.filter(item => item.to[0] === email && item.subject.startsWith("Your Worldbuilder Maps sign-in code")).at(-1)?.subject.slice(-6) ?? "";
    return code;
  }).toMatch(/^\d{6}$/);
  return code;
}

test("the admin gives an account no daily limit; it applies only when the customer is signed in", async ({ page, browser }) => {
  const email = `tester-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  // The customer signs in, so the account exists.
  await page.goto("/account");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  // All six digits sign in without pressing Sign in.
  await page.getByLabel("6-digit code").fill(await latestCode(page, email));
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  const customer = sql(`select id from public.map_customers where email = '${email}'`);
  sql(`insert into public.map_illustration_usage (visitor, address) select 'account:${customer}', 'elsewhere' from generate_series(1, 4)`);

  // The operator finds the account and lifts the limit.
  const admin = await browser.newContext();
  const operator = await admin.newPage();
  sql("delete from public.map_admin_logins");
  await operator.goto("/admin");
  await operator.getByLabel("Admin password").fill("e2e-admin-password");
  await operator.getByRole("button", { name: "Sign in" }).click();
  await operator.getByRole("link", { name: "Customers" }).click();
  await operator.getByLabel("Search by email").fill(email);
  await operator.getByRole("row", { name: new RegExp(email.replace(/[.]/g, "\\.")) }).getByRole("button", { name: email }).click();
  await expect(operator.getByText("Usual (4 a day)")).toBeVisible();
  await expect(operator.getByRole("definition").filter({ hasText: /^4$/ }).first()).toBeVisible();
  await operator.getByLabel("No daily limit").check();
  await operator.getByRole("button", { name: "Save allowance" }).click();
  await expect(operator.getByRole("status").filter({ hasText: `Saved: ${email} now has no limit.` })).toBeVisible();
  await expect(operator.getByRole("row", { name: new RegExp(email.replace(/[.]/g, "\\.")) }).getByText("No limit")).toBeVisible();
  expect((await operator.request.patch(`/api/admin/customers/${customer}`, { data: { perDay: -1, unlimited: false },
    headers: { origin: new URL(operator.url()).origin } })).status()).toBe(400);
  await admin.close();

  // Signed in, the studio shows no limit and illustrates past four.
  await openStudio(page);
  await uploadSketch(page);
  await page.getByRole("button", { name: "Confirm framing" }).click();
  await page.getByRole("button", { name: "Next: Create" }).click();
  await page.getByRole("checkbox", { name: "I own or have the rights" }).check();
  await expect(page.getByText("No daily illustration limit on this account.")).toBeVisible();
  await page.getByRole("button", { name: "Create my map" }).click();
  await expect(finishedMap(page)).toBeVisible();

  // A browser that only saved a map with that address gets the usual limit.
  const other = await browser.newContext();
  const visitor = await other.newPage();
  await steer(visitor, { imageDelayMs: 50 });
  await openStudio(visitor);
  await uploadSketch(visitor);
  await visitor.getByRole("button", { name: "Save your map" }).click();
  await visitor.getByRole("dialog", { name: "Save your map" }).getByLabel("Email address").fill(email);
  await visitor.getByRole("button", { name: "Save map" }).click();
  await visitor.getByRole("dialog", { name: "Check your email" }).getByRole("button", { name: "Later" }).click();
  await expect(visitor.getByText(`Saved to ${email}.`)).toBeVisible();
  await visitor.getByRole("button", { name: "Confirm framing" }).click();
  await visitor.getByRole("button", { name: "Next: Create" }).click();
  await expect(visitor.getByText("No daily illustration limit on this account.")).toHaveCount(0);
  await expect(visitor.getByRole("status").filter({ hasText: "You've used today's illustrations" })).toBeVisible();
  await other.close();
});
