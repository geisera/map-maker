import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { finishedMap, illustrate, openStudio, resetServices, sql, toOrder, uploadSketch } from "./support/helpers";
import { checkout, field, pay, type Row } from "./support/orders";

// Follow-up emails from the daily cron: an unfinished saved map, an abandoned order and a review request,
// held until the admin sets a postal address, sent once each, with a working unsubscribe link; and the
// review page they lead to.

type Sent = { from: string; to: string[]; subject: string; text: string; html: string; reply_to?: string; headers?: Record<string, string>; idempotencyKey: string };
const sentTo = async (page: Page, email: string) =>
  (await (await page.request.get(`${servicesUrl}/__resend/emails`)).json() as Sent[]).filter(item => item.to[0] === email && item.idempotencyKey?.startsWith("followup-"));
const runCron = async (page: Page) => {
  const response = await page.request.get("/api/cron/fulfilment", { headers: { authorization: "Bearer cron-e2e" } });
  expect(response.status()).toBe(200);
  return (await response.json()).followUps as { sent: number; held: number; skipped: number; failed: number };
};
const followUp = (kind: string, subject: string) => sql(`select status from public.map_followups where kind = '${kind}' and subject_id = '${subject}'`);

async function signIn(page: Page) {
  sql("delete from public.map_admin_logins");
  await page.goto("/admin");
  await page.getByLabel("Admin password").fill("e2e-admin-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

test.beforeEach(async ({ page }, info) => {
  // The cron works on the whole database, so one width runs these.
  test.skip(info.project.name !== "desktop");
  await resetServices(page);
  sql("update public.map_marketing_settings set postal_address = null, abandoned_order_enabled = true, abandoned_order_days = 3, unfinished_map_enabled = true, unfinished_map_days = 7, review_request_enabled = true, review_request_days = 14");
});
test.afterEach(() => {
  sql("delete from public.map_admin_logins");
  sql("update public.map_marketing_settings set postal_address = null");
});

test("reminders for an unfinished map and an abandoned order wait for the postal address, then send once", async ({ page }) => {
  const email = `follow-${Date.now()}@example.com`;
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
  // Saving the map with an email address agrees to our emails (the form says so).
  await page.getByRole("button", { name: "Save your map" }).click();
  const dialog = page.getByRole("dialog", { name: "Save your map" });
  await expect(dialog.getByText(/By giving us your email you agree to the terms/)).toBeVisible();
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByRole("button", { name: "Save map" }).click();
  await expect(page.getByRole("dialog", { name: "Check your email" })).toContainText(`We sent a sign-in link to ${email}.`);
  await page.keyboard.press("Escape");
  expect(sql(`select source from public.map_email_consents where email = '${email}'`)).toBe("saved_map");
  const project = sql(`select p.id from public.map_projects p join public.map_customers c on c.id = p.owner_user where c.email = '${email}'`);

  const age = (days: number) => {
    sql(`update public.map_orders set created_at = created_at - interval '${days} days' where project_id = '${project}'`);
    sql(`update public.map_projects set updated_at = updated_at - interval '${days} days' where id = '${project}'`);
  };

  // Four days since the last studio activity, with no order: the abandoned-order reminder is due, but there
  // is no postal address yet. The unfinished-map reminder (seven days) is not due yet.
  age(4);
  expect((await runCron(page)).held).toBeGreaterThanOrEqual(1);
  expect(followUp("abandoned_order", project)).toBe("held");
  expect(followUp("unfinished_map", project)).toBe("");
  // Eight days: both are due.
  age(4);
  await runCron(page);
  expect(followUp("unfinished_map", project)).toBe("held");
  expect(await sentTo(page, email)).toHaveLength(0);
  await signIn(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Follow-ups" }).click();
  await expect(page.getByRole("status").filter({ hasText: "No follow-up emails are sent until a postal address is set" })).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(`Unfinished map ${email.replace(/[.]/g, "\\.")} Held`) })).toBeVisible();
  await expect(page.getByText("Sent 3 days after the last studio activity on a saved map with no paid order.")).toBeVisible();

  // The customer comes back, goes to checkout and leaves without paying: that is new activity, so neither
  // reminder is due now (the map is no longer "unfinished" at all).
  await openStudio(page);
  await toOrder(page);
  const order = page.getByRole("region", { name: "Order a print" });
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();
  await order.getByRole("radio", { name: "Fine art poster" }).check();
  await order.getByRole("radio", { name: "12 × 18 in" }).check();
  await order.getByRole("radio", { name: "Standard" }).check();
  await order.getByLabel("Where should we ship it? (ZIP)").fill("17101");
  await order.getByRole("checkbox", { name: "Looks good, print it exactly as shown." }).check();
  await order.getByRole("button", { name: /^Continue to checkout — \$/ }).click();
  await page.waitForURL(/__stripe\/pay\//);
  await runCron(page);
  expect(followUp("abandoned_order", project)).toBe("skipped");
  expect(followUp("unfinished_map", project)).toBe("skipped");
  // Two days later it is still not due; three days after the checkout it is again. An unpaid checkout does not stop it.
  age(2);
  await runCron(page);
  expect(followUp("abandoned_order", project)).toBe("skipped");
  age(2);
  await runCron(page);
  expect(followUp("abandoned_order", project)).toBe("held");
  expect(followUp("unfinished_map", project)).toBe("skipped");

  // The admin sets the address (and checks the days); the next run sends the held reminder.
  await page.goto("/admin/follow-ups");
  await expect(page.getByLabel("Days").first()).toHaveValue("3");
  await page.getByLabel("Address").fill("Worldbuilder Maps\nPO Box 123\nHarrisburg, PA 17101");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved" })).toBeVisible();
  await runCron(page);
  expect(followUp("abandoned_order", project)).toBe("sent");
  const [reminder] = await sentTo(page, email);
  expect(reminder).toMatchObject({ from: "Worldbuilder Maps <hello@example.test>", subject: "Your map is ready to order", reply_to: "orders@example.test" });
  expect(reminder.text).toContain("/create");
  expect(reminder.text).toContain("PO Box 123\nHarrisburg, PA 17101");
  expect(reminder.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  // Sent once only.
  await runCron(page);
  expect(await sentTo(page, email)).toHaveLength(1);

  // The unsubscribe link: opening it changes nothing; the button unsubscribes.
  const link = /Unsubscribe: (\S+)/.exec(reminder.text)![1];
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  expect(sql(`select coalesce(unsubscribed_at::text, 'no') from public.map_email_consents where email = '${email}'`)).toBe("no");
  await page.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${email} won't get reminders` })).toBeVisible();
  expect(sql(`select unsubscribed_at is not null from public.map_email_consents where email = '${email}'`)).toBe("t");
  // Mail apps' one-click unsubscribe works too; a wrong key is refused.
  const oneClick = /<([^>]+)>/.exec(reminder.headers!["List-Unsubscribe"])![1];
  expect((await page.request.post(oneClick.replace(/^https?:\/\/[^/]+/, ""), { form: { "List-Unsubscribe": "One-Click" } })).status()).toBe(200);
  expect((await page.request.post(`/api/unsubscribe?email=${encodeURIComponent(email)}&key=${"x".repeat(32)}`)).status()).toBe(400);
});

test("a review request goes out 14 days after shipping, and the review is stored for the admin", async ({ page }) => {
  const email = `review-${Date.now()}@example.com`;
  sql("update public.map_marketing_settings set postal_address = 'PO Box 123\nHarrisburg, PA 17101'");
  const row: Row = await checkout(page);
  expect((await pay(page, row, { email })).status()).toBe(204);
  await expect.poll(() => sql(`select source from public.map_email_consents where email = '${email}'`), { timeout: 15_000 }).toBe("order");
  // Let printing finish submitting first, so nothing carries on into later tests.
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("submitted");
  sql(`update public.map_orders set fulfilment_status = 'shipped',
    shipments = '[{"id":"shp_1","carrier":"USPS","service":"Ground","trackingNumber":"9400","trackingUrl":null,"dispatchedAt":"${new Date(Date.now() - 13 * 86_400_000).toISOString()}","status":"Shipped"}]'
    where id = '${row.id}'`);
  // Thirteen days after shipping: not yet.
  await runCron(page);
  expect(await sentTo(page, email)).toHaveLength(0);
  sql(`update public.map_orders set shipments = jsonb_set(shipments, '{0,dispatchedAt}', to_jsonb('${new Date(Date.now() - 15 * 86_400_000).toISOString()}'::text)) where id = '${row.id}'`);
  await runCron(page);
  const [request] = await sentTo(page, email);
  expect(request.subject).toBe("How did your map print turn out?");

  // The link opens the review page for this order.
  await page.goto(/Leave a review: (\S+)/.exec(request.text)![1].replace(/^https?:\/\/[^/]+/, ""));
  await expect(page.getByRole("heading", { name: "How did your print turn out?" })).toBeVisible();
  await expect(page.getByText(`Order ${row.merchant_reference}`)).toBeVisible();
  await expect(page.getByText(/may show it, with the name you give, on this site and in its marketing/)).toBeVisible();
  await page.getByRole("radio", { name: "Thumbs up" }).check();
  await page.getByLabel("Your name (optional)").fill("Ada L.");
  await page.getByLabel("Your review (optional)").fill("The colours are gorgeous.");
  await page.getByRole("button", { name: "Send review" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Thank you! Your review is saved." })).toBeVisible();
  expect(JSON.parse(sql(`select json_build_object('up', thumbs_up, 'name', name, 'comment', comment) from public.map_reviews where order_id = '${row.id}'`)))
    .toEqual({ up: true, name: "Ada L.", comment: "The colours are gorgeous." });
  // A wrong key can't read or write the review.
  expect((await page.request.get(`/api/reviews?order=${row.id}&key=${"x".repeat(32)}`)).status()).toBe(404);

  await signIn(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Reviews" }).click();
  const review = page.getByRole("listitem").filter({ hasText: row.merchant_reference });
  await expect(review).toContainText("Thumbs up");
  await expect(review).toContainText("Ada L.");
  await expect(review).toContainText("The colours are gorgeous.");
  // A reviewed order isn't asked again.
  await runCron(page);
  expect(await sentTo(page, email)).toHaveLength(1);
});
