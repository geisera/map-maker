import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { resetServices, sql, steer } from "./support/helpers";
import { checkout, emails, field, pay, prodigiOrders, signedEvent } from "./support/orders";

// The orders admin, against stand-ins for Stripe (refunds, payments, charges), Prodigi (orders, cancellation) and Resend.

test.beforeEach(async ({ page }) => { await resetServices(page); });

async function signIn(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Admin password").fill("e2e-admin-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

const events = (id: string, kind: string) =>
  sql(`select coalesce(json_agg(detail order by created_at), '[]') from public.map_order_events where order_id = '${id}' and kind = '${kind}'`);

test("the admin needs the password, and its API refuses requests without a session or from other sites", async ({ page }) => {
  sql("delete from public.map_admin_logins");
  expect((await page.request.get("/api/admin/orders")).status()).toBe(401);
  await page.goto("/admin");
  await page.getByLabel("Admin password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("main [role=alert]")).toHaveText("That password is not correct.");
  await signIn(page);
  // Other tests share the database, so the list may or may not be empty; it must finish loading.
  await expect(page.getByText("Loading orders…")).toHaveCount(0);
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
  // Signed in, but a state-changing request without this site's Origin is refused.
  const forged = await page.request.post("/api/admin/orders/00000000-0000-4000-8000-000000000000/actions",
    { data: { action: "release" }, headers: { origin: "https://evil.example" } });
  expect(forged.status()).toBe(403);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Admin password")).toBeVisible();
  expect((await page.request.get("/api/admin/orders")).status()).toBe(401);

  // Ten failed attempts lock the address out for 15 minutes.
  for (let attempt = 0; attempt < 10; attempt++)
    await page.request.post("/api/admin/session", { data: { password: "wrong-password-x" }, headers: { origin: new URL(page.url()).origin } });
  const locked = await page.request.post("/api/admin/session", { data: { password: "e2e-admin-password" }, headers: { origin: new URL(page.url()).origin } });
  expect(locked.status()).toBe(429);
  sql("delete from public.map_admin_logins");
});

test("a held order can be sent at Prodigi's current price, then cancelled at Prodigi and refunded", async ({ page }) => {
  sql("delete from public.map_admin_logins");
  const row = await checkout(page);
  await steer(page, { quoteSurchargeCents: 110 });
  expect((await pay(page, row)).status()).toBe(204);
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("on_hold");
  // The operator is alerted.
  await expect.poll(async () => (await emails(page)).filter(item => item.to[0] === "ops@example.test").map(item => item.subject))
    .toEqual([`[Worldbuilder Maps] ${row.merchant_reference}: Order on hold`]);

  await signIn(page);
  await page.getByRole("link", { name: row.merchant_reference }).click();
  await expect(page.getByRole("heading", { name: row.merchant_reference })).toBeVisible();
  await expect(page.getByRole("region", { name: "Customer" }).getByText("Ada Lovelace")).toBeVisible();
  const charges = page.getByRole("region", { name: "Prodigi charges" });
  await expect(charges).toContainText("Not sent to Prodigi yet.");
  // Before it is sent, the packing slip is a preview of the one the order will get.
  const slip = page.getByRole("region", { name: "Packing slip" });
  await expect(slip.getByText("Preview")).toBeVisible();
  await expect(slip.getByRole("img", { name: /Packing slip preview/ })).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Accept current price and send" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Released." })).toContainText("submitted");
  expect(field(row.id, "fulfilment_status")).toBe("submitted");
  expect(JSON.parse(events(row.id, "price_rise_accepted"))).toEqual([{ quotedCents: 1979, currentCents: 2089 }]);
  const [sent] = await prodigiOrders(page);
  expect(sent.request.merchantReference).toBe(row.merchant_reference);

  // Prodigi's charges are read live: the invoice, each line, the total, and the margin on the $34.79 paid before tax.
  const charge = sent.order.charges[0];
  const billedCents = Math.round(Number(charge.totalCost.amount) * 100);
  await expect(charges).toContainText(`Invoice ${charge.prodigiInvoiceNumber}`);
  await expect(slip.getByText("Sent to Prodigi")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Packing slip made" })).toHaveCount(1);
  await expect(charges.getByRole("row", { name: /Total billed/ })).toContainText(`$${charge.totalCost.amount}`);
  await expect(charges.getByRole("cell", { name: /shipping/ })).toBeVisible();
  const marginCents = 3479 - billedCents;
  await expect(charges.getByText("Margin, before Stripe fees").locator("xpath=following-sibling::dd[1]"))
    .toHaveText(`$${(marginCents / 100).toFixed(2)}`);

  // Cancel and refund: Prodigi cancels, Stripe refunds the full $36.88 ($34.79 + $2.09 tax), and the customer is emailed.
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Cancel and refund" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cancelled and refunded" })).toContainText("36.88 USD");
  expect(field(row.id, "fulfilment_status")).toBe("cancelled");
  expect(field(row.id, "refunded_cents")).toBe("3688");
  const refunds = await (await page.request.get(`${servicesUrl}/__stripe/refunds`)).json();
  expect(refunds).toHaveLength(1);
  expect((await prodigiOrders(page))[0].order).toMatchObject({ status: { stage: "Cancelled" } });
  expect((await emails(page)).map(item => item.subject)).toContain(`Your order ${row.merchant_reference} has been cancelled and refunded`);
  await expect(page.getByRole("button", { name: "Cancel and refund" })).toHaveCount(0);

  // The customer's page shows the cancellation; a repeated refund request is refused.
  const again = await page.request.post(`/api/admin/orders/${row.id}/actions`, { data: { action: "cancel_refund" }, headers: { origin: new URL(page.url()).origin } });
  expect(again.status()).toBe(409);
});

test("Prodigi refusing to cancel stops the refund, and Stripe refunds and disputes are recorded", async ({ page }) => {
  sql("delete from public.map_admin_logins");
  const row = await checkout(page);
  expect((await pay(page, row)).status()).toBe(204);
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("submitted");
  await steer(page, { refuseCancel: true });

  await signIn(page);
  await page.goto(`/admin/orders/${row.id}`);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Cancel and refund" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Prodigi would not cancel" })).toContainText("Nothing was refunded");
  expect(field(row.id, "fulfilment_status")).toBe("submitted");
  expect(await (await page.request.get(`${servicesUrl}/__stripe/refunds`)).json()).toHaveLength(0);

  // A $5 refund made in the Stripe dashboard, then a dispute, arrive by webhook.
  const refund = await (await page.request.post(`${servicesUrl}/__stripe/dashboard_refund/${row.stripe_session_id}`, { data: { amount: 500 } })).json();
  const refunded = signedEvent("charge.refunded", { id: refund.charge, object: "charge", payment_intent: `pi_${row.stripe_session_id}`, amount_refunded: 500 });
  expect((await page.request.post("/api/webhooks/stripe", { data: refunded.payload, headers: { "stripe-signature": refunded.signature, "Content-Type": "application/json" } })).status()).toBe(204);
  expect(field(row.id, "refunded_cents")).toBe("500");
  const dispute = signedEvent("charge.dispute.created", { id: "dp_1", object: "dispute", payment_intent: `pi_${row.stripe_session_id}`, reason: "fraudulent", created: 1796240000 });
  expect((await page.request.post("/api/webhooks/stripe", { data: dispute.payload, headers: { "stripe-signature": dispute.signature, "Content-Type": "application/json" } })).status()).toBe(204);
  expect(field(row.id, "disputed_at")).not.toBe("");
  const alerts = (await emails(page)).filter(item => item.to[0] === "ops@example.test").map(item => item.subject);
  expect(alerts).toEqual([`[Worldbuilder Maps] ${row.merchant_reference}: Refund recorded from Stripe`, `[Worldbuilder Maps] ${row.merchant_reference}: Payment disputed`]);

  await page.goto("/admin");
  await expect(page.getByRole("row").filter({ hasText: row.merchant_reference })).toContainText("Disputed");
  await expect(page.getByRole("row").filter({ hasText: row.merchant_reference })).toContainText("Part refunded");
});

test("the print catalogue check reports each print, its costs and prices, and any print Prodigi cannot supply", async ({ page }) => {
  sql("delete from public.map_admin_logins");
  await steer(page, { unavailableSkus: ["GLOBAL-CAN-16X24"] });
  await signIn(page);
  await page.getByRole("link", { name: "Print catalogue" }).click();
  await page.getByRole("button", { name: "Check with Prodigi" }).click();
  await expect(page.getByRole("status").filter({ hasText: "prints cannot be ordered" })).toContainText("3 of 12 prints cannot be ordered.");
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(row("Stretched canvas, 16 × 24 in · Black")).toContainText("Unavailable");
  await expect(row("Stretched canvas, 16 × 24 in · Black")).toContainText("GLOBAL-CAN-16X24 is not in the print catalogue.");
  await expect(page.getByRole("row").filter({ hasText: "Framed print" })).toHaveCount(0);
  // A poster's Standard cost, shipping and the $15 markup add up to the customer's price.
  const poster = row("Fine art poster, 12 × 18 in");
  await expect(poster.getByText("OK")).toBeVisible();
  await expect(poster).toContainText(/\$\d+\.\d\d \+ \$8\.99 → \$\d+\.\d\d/);
  sql("delete from public.map_admin_logins");
});

test("the print preview shows an order's map enlarged to each print size", async ({ page }) => {
  sql("delete from public.map_admin_logins");
  const row = await checkout(page);
  await signIn(page);
  await page.goto(`/admin/orders/${row.id}`);
  await page.getByRole("link", { name: "Print preview" }).click();
  await expect(page.getByRole("heading", { name: `Print preview · ${row.merchant_reference}` })).toBeVisible();
  const facts = page.getByTestId("print-facts");
  // The order is a 12 × 18 poster of a 3504 × 2336 landscape map (the sketch is wider than tall): 5400 × 3600 px, about 1.54× larger.
  await expect(facts).toContainText("3504 × 2336 px");
  await expect(facts).toContainText("5400 × 3600 px");
  await expect(facts).toContainText("1.54×");
  await expect(page.getByRole("radio", { name: "12 × 18 in" })).toBeChecked();

  const square = page.getByRole("img", { name: /one print pixel per screen pixel/ });
  await expect.poll(() => square.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(900);
  await page.getByRole("radio", { name: "24 × 36 in" }).check();
  await expect(facts).toContainText("10800 × 7200 px");
  await expect(facts).toContainText("Soft up close");
  await page.getByRole("radio", { name: "2 by 2 inches" }).check();
  await page.getByRole("button", { name: "Choose the spot to look at closely" }).click({ position: { x: 5, y: 5 } });
  await expect.poll(() => square.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(600);
  await expect(square).toHaveAttribute("src", /x=0\.0\d\d&y=0\.0\d\d&inches=2/);
  sql("delete from public.map_admin_logins");
});

test("the print file on an order opens the full-size image, for the admin only", async ({ page, context }) => {
  sql("delete from public.map_admin_logins");
  const row = await checkout(page);
  expect((await pay(page, row)).status()).toBe(204);
  await expect.poll(() => field(row.id, "print_asset_key"), { timeout: 30_000 }).toBe(`${row.id}.jpg`);
  // Without an admin session the link is refused.
  expect((await page.request.get(`/api/admin/orders/${row.id}/print-file`, { maxRedirects: 0 })).status()).toBe(401);

  await signIn(page);
  await page.goto(`/admin/orders/${row.id}`);
  const link = page.getByRole("link", { name: new RegExp(`^${row.id}\\.jpg`) });
  await expect(link).toHaveAttribute("target", "_blank");
  const [view] = await Promise.all([context.waitForEvent("page"), link.click()]);
  await view.waitForLoadState();
  // It lands on a short-lived storage link that shows the 5400 × 3600 px print file.
  expect(view.url()).toMatch(/\/storage\/v1\/object\/sign\/map-prints\//);
  await expect.poll(() => view.evaluate(() => {
    const image = document.querySelector("img");
    return image?.complete ? `${image.naturalWidth}x${image.naturalHeight}` : "";
  })).toBe("5400x3600");
  await view.close();
  sql("delete from public.map_admin_logins");
});

test("the admin sets the print markup, the digital file's price and the illustration prompt", async ({ page }) => {
  await signIn(page);
  const restore = { markup: "15.00", digitalPrice: "7.00", promptSketch: "", promptEdit: "", treatments: {} };
  try {
    await page.getByRole("link", { name: "Pricing" }).click();
    await expect(page.getByRole("heading", { name: "Pricing" })).toBeVisible();
    await expect(page.getByLabel("Markup per print")).toHaveValue("15.00");
    await expect(page.getByLabel("Digital file price")).toHaveValue("7.00");
    await page.getByLabel("Markup per print").fill("20");
    await page.getByLabel("Digital file price").fill("9.50");
    await page.getByRole("button", { name: "Save prices" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Prices saved." })).toBeVisible();
    await expect(page.getByRole("region", { name: "Changes" }).getByRole("listitem").first()).toContainText("markup $15.00 → $20.00, digital file $7.00 → $9.50");
    expect(sql("select unit_markup_cents || ' ' || digital_price_cents from public.map_app_settings")).toBe("2000 950");
    expect((await (await page.request.get("/api/catalog")).json()).digital.priceCents).toBe(950);

    await page.getByRole("link", { name: "Illustration prompt" }).click();
    await expect(page.getByRole("heading", { name: "Illustration prompt" })).toBeVisible();
    await expect(page.getByText("The built-in prompt is in use.")).toBeVisible();
    const sketch = page.getByLabel("Sketch prompt");
    await expect(sketch).toHaveValue(/^Redraw this specific sketch/);
    // Each placeholder is required.
    await sketch.fill("Paint this sketch in {style}. Notes: {directions}");
    await page.getByRole("button", { name: "Save prompt" }).click();
    await expect(page.locator("main [role=alert]")).toHaveText("The sketch prompt must include {lettering}.");
    await sketch.fill("Paint this sketch in {style}. Notes: {directions}{lettering}");
    await page.getByLabel("Vibrant Watercolor").fill("bold gouache");
    await page.getByRole("button", { name: "Save prompt" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Prompt saved." })).toBeVisible();
    expect(sql("select prompt_sketch || ' | ' || coalesce(prompt_edit, 'default') || ' | ' || style_treatments::text from public.map_app_settings"))
      .toBe('Paint this sketch in {style}. Notes: {directions}{lettering} | default | {"vibrant-watercolor": "bold gouache"}');
    // Reset puts the default text back; saving it stores no custom prompt.
    await page.getByRole("button", { name: "Reset to default" }).first().click();
    await expect(sketch).toHaveValue(/^Redraw this specific sketch/);
    await page.getByRole("button", { name: "Reset to default" }).last().click();
    await page.getByRole("button", { name: "Save prompt" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Prompt saved." })).toBeVisible();
    expect(sql("select coalesce(prompt_sketch, 'default') || ' ' || style_treatments::text from public.map_app_settings")).toBe("default {}");
    await expect(page.getByText("The built-in prompt is in use.")).toBeVisible();

    // Only the admin can read or change them.
    const forged = await page.request.put("/api/admin/settings", { data: restore, headers: { origin: "https://evil.example" } });
    expect(forged.status()).toBe(403);
  } finally {
    expect((await page.request.put("/api/admin/settings", { data: restore, headers: { origin: new URL(page.url()).origin } })).status()).toBe(200);
  }
  expect(sql("select unit_markup_cents || ' ' || digital_price_cents from public.map_app_settings")).toBe("1500 700");
});

test("the customer list searches, filters, sorts and pages through accounts", async ({ page }) => {
  const tag = `list${Date.now()}`;
  sql(`insert into public.map_customers (email, created_at)
    select '${tag}-' || lpad(n::text, 2, '0') || '@example.com', now() - n * interval '1 hour' from generate_series(1, 30) n`);
  sql(`update public.map_customers set illustrations_unlimited = true where email = '${tag}-07@example.com'`);
  sql(`insert into public.map_email_consents (email, source) values ('${tag}-03@example.com', 'sign_in')`);
  sql(`insert into public.map_email_consents (email, source, unsubscribed_at) values ('${tag}-04@example.com', 'sign_in', now())`);
  await signIn(page);
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Customers" }).click();
  await page.getByLabel("Search by email").fill(tag);
  const pages = page.getByRole("navigation", { name: "Customer pages" });
  await expect(pages.getByRole("status")).toHaveText("Showing 1–25 of 30");
  const emails = page.getByRole("table").locator("tbody tr td:first-child");
  // Newest account first by default.
  await expect(emails.first()).toHaveText(`${tag}-01@example.com`);
  await pages.getByRole("button", { name: "Next" }).click();
  await expect(pages.getByRole("status")).toHaveText("Showing 26–30 of 30");
  await expect(emails).toHaveCount(5);
  await expect(emails.last()).toHaveText(`${tag}-30@example.com`);
  // Sorting goes back to the first page; a second click reverses it.
  await page.getByRole("columnheader", { name: "Email" }).getByRole("button").click();
  await expect(page.getByRole("columnheader", { name: "Email" })).toHaveAttribute("aria-sort", "ascending");
  await expect(emails.first()).toHaveText(`${tag}-01@example.com`);
  await page.getByRole("columnheader", { name: "Email" }).getByRole("button").click();
  await expect(emails.first()).toHaveText(`${tag}-30@example.com`);
  // Filters.
  await page.getByLabel("Filter", { exact: true }).selectOption("allowance");
  await expect(emails).toHaveText([`${tag}-07@example.com`]);
  await expect(page.getByRole("row", { name: new RegExp(`${tag}-07`) }).getByText("No limit")).toBeVisible();
  await page.getByLabel("Filter", { exact: true }).selectOption("subscribed");
  await expect(emails).toHaveText([`${tag}-03@example.com`]);
  await page.getByLabel("Filter", { exact: true }).selectOption("unsubscribed");
  await expect(emails).toHaveText([`${tag}-04@example.com`]);
  await page.getByLabel("Filter", { exact: true }).selectOption("ordered");
  await expect(page.getByText(`No customer whose email contains “${tag}” matches this filter.`)).toBeVisible();
  await page.getByLabel("Filter", { exact: true }).selectOption("all");
  await page.getByLabel("Search by email").fill(`${tag}-12@`);
  await expect(emails).toHaveText([`${tag}-12@example.com`]);
  // Choosing one opens its illustration allowance.
  await page.getByRole("button", { name: `${tag}-12@example.com` }).click();
  await expect(page.getByRole("heading", { name: `${tag}-12@example.com` })).toBeVisible();
  await expect(page.getByLabel("Illustrations a day")).toBeVisible();
  await page.getByLabel("Search by email").fill(`${tag}-nobody`);
  await expect(page.getByText(`No customer whose email contains “${tag}-nobody”.`)).toBeVisible();
  // Bad parameters fall back to the defaults; only the admin can list customers.
  expect((await page.request.get(`/api/admin/customers?sort=password&filter=x&page=-4&q=${tag}`)).status()).toBe(200);
  const anonymous = await page.context().browser()!.newContext();
  expect((await anonymous.request.get(new URL("/api/admin/customers", page.url()).href)).status()).toBe(401);
  await anonymous.close();
});

test("a customer's orders show their status and tracking numbers", async ({ page }) => {
  const email = `orders${Date.now()}@example.com`;
  const row = await checkout(page);
  expect((await pay(page, row, { email })).status()).toBe(204);
  // Let the print go to Prodigi first, so nothing from this order reaches the next test.
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("submitted");
  sql(`insert into public.map_customers (email) values ('${email}') on conflict do nothing`);
  sql(`update public.map_orders set fulfilment_status = 'shipped', shipments = '[{"id":"sh_1","carrier":"USPS","service":"Ground","trackingNumber":"9400111899223197428490","trackingUrl":"https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223197428490","dispatchedAt":"2026-12-08T15:00:00Z","status":"Shipped"}]'::jsonb where id = '${row.id}'`);
  await signIn(page);
  await page.goto("/admin/customers");
  await page.getByLabel("Search by email").fill(email);
  await page.getByRole("button", { name: email }).click();
  const orders = page.getByRole("region", { name: "Orders" });
  const line = orders.getByRole("row", { name: new RegExp(row.merchant_reference) });
  await expect(line.getByRole("cell", { name: "Fine art poster, 12 × 18 in" })).toBeVisible();
  await expect(line.getByText("Shipped")).toBeVisible();
  await expect(line.getByText("USPS")).toBeVisible();
  await expect(line.getByRole("link", { name: "9400111899223197428490" })).toHaveAttribute("href", "https://tools.usps.com/tracking/9400111899223197428490");
  await line.getByRole("link", { name: row.merchant_reference }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/orders/${row.id}$`));

  // The orders table links each shipment's tracking too.
  await page.goto("/admin");
  await page.getByRole("navigation", { name: "Show" }).getByRole("button", { name: "All paid" }).click();
  await expect(page.getByRole("link", { name: `Track ${row.merchant_reference} (9400111899223197428490)` }))
    .toHaveAttribute("href", "https://tools.usps.com/tracking/9400111899223197428490");
});
