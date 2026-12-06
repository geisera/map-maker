import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { servicesUrl } from "./support/env.mjs";
import { resetServices, sql, steer } from "./support/helpers";
import { checkout, emails, field, pay, prodigiOrders } from "./support/orders";

// From payment to shipped, against stand-ins for Stripe, Prodigi's sandbox, Supabase Storage and Resend.
// Stand-in cost of a 12 × 18 poster: 12 × 18 × 5 = $10.80 (+ $15 markup); Standard shipping $8.99.

test.beforeEach(async ({ page }) => { await resetServices(page); });

test("a paid order is printed from the approved proof, sent to Prodigi once, and tracked to delivery", async ({ page, browser }) => {
  const row = await checkout(page);
  expect((await pay(page, row)).status()).toBe(204);
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("submitted");

  // The customer and address come from Stripe; the print file is the proof at Prodigi's print area.
  expect(JSON.parse(field(row.id, "customer"))).toMatchObject({ name: "Ada Lovelace", email: "ada@example.com",
    address: { line1: "1 Market St", city: "Harrisburg", state: "PA", postalCode: "17101", country: "US" } });
  expect(field(row.id, "print_asset_key")).toBe(`${row.id}.jpg`);
  // The order total stays pre-tax; Stripe Tax's amount is recorded beside it.
  expect([field(row.id, "total_cents"), field(row.id, "tax_cents")]).toEqual(["3479", "209"]);
  const event = JSON.parse(sql(`select detail from public.map_order_events where order_id = '${row.id}' and kind = 'print_file'`));
  expect(event).toMatchObject({ width: 5400, height: 3600 });

  const [sent] = await prodigiOrders(page);
  expect(sent.request).toMatchObject({
    merchantReference: row.merchant_reference, idempotencyKey: row.merchant_reference, shippingMethod: "Standard",
    recipient: { name: "Ada Lovelace", email: "ada@example.com", address: { line1: "1 Market St", postalOrZipCode: "17101",
      countryCode: "US", townOrCity: "Harrisburg", stateOrCounty: "PA" } },
    items: [{ sku: "GLOBAL-FAP-12X18", copies: 1, sizing: "fillPrintArea" }],
  });
  expect(sent.request.callbackUrl).toMatch(new RegExp(`/api/webhooks/prodigi\\?order=${row.id}&token=[0-9a-f]{40}$`));
  // Prodigi could download the file through the signed link, and it matched the checksum.
  expect(sent.asset).toMatchObject({ status: 200, md5Matches: true });
  expect(sent.asset.bytes).toBeGreaterThan(100_000);
  // The per-order packing slip went with it: a 2480 × 3508 b&w JPEG Prodigi could download.
  expect(sent.request.branding).toEqual({ packing_slip_bw: { url: expect.stringContaining(`${row.id}-packing-slip.jpg`) } });
  expect(sent.slip).toMatchObject({ status: 200, type: "image/jpeg" });
  const slip = await sharp(Buffer.from(sent.slip!.base64, "base64")).metadata();
  expect([slip.format, slip.width, slip.height, slip.channels]).toEqual(["jpeg", 2480, 3508, 1]);
  expect(sql(`select count(*) from public.map_order_events where order_id = '${row.id}' and kind = 'packing_slip'`)).toBe("1");
  expect(field(row.id, "prodigi_order_id")).toBe(sent.order.id);

  // A repeated Stripe event, and the order page, never order twice.
  expect((await pay(page, row)).status()).toBe(204);
  await page.goto(`/order/${row.id}`);
  await expect(page.getByText("Your print has been sent to our print partner.")).toBeVisible();
  await expect(page.getByText("Sales tax")).toBeVisible();
  await expect(page.getByText("$2.09")).toBeVisible();
  await expect(page.getByText("$36.88")).toBeVisible();
  await expect(page.getByText("Sent to printer")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await prodigiOrders(page)).toHaveLength(1);

  // Prodigi ships it and calls back; the status page shows tracking and the customer is emailed once.
  const shipped = await (await page.request.post(`${servicesUrl}/__prodigi/ship/${sent.order.id}`)).json();
  expect(shipped.callback).toBe(204);
  expect(field(row.id, "fulfilment_status")).toBe("shipped");
  await page.reload();
  await expect(page.getByText("Your print has shipped.")).toBeVisible();
  await expect(page.getByRole("link", { name: "9400100000000000000000" })).toHaveAttribute("href", /usps\.com/);
  await expect(page.getByText("USPS Priority Mail")).toBeVisible();

  const sentEmails = await emails(page);
  expect(sentEmails.map(item => item.subject)).toEqual([
    `Your print order ${row.merchant_reference} is confirmed`, `Your print order ${row.merchant_reference} has shipped`]);
  expect(sentEmails[0].to).toEqual(["ada@example.com"]);
  // $34.79 plus the stand-in's 6% sales tax ($2.09).
  expect(sentEmails[0].text).toContain("$36.88 for 1 × Fine art poster, 12 × 18 in");
  expect(sentEmails[1].text).toContain("tracking number 9400100000000000000000");

  // The order link in the email opens on another device (a fresh browser with no draft cookie)...
  const link = /Order status: (\S+)/.exec(sentEmails[0].text)![1];
  expect(link).toMatch(new RegExp(`/order/${row.id}\\?key=[A-Za-z0-9_-]{32}$`));
  const phone = await browser.newContext();
  const other = await phone.newPage();
  await other.goto(link);
  await expect(other.getByText("Your print has shipped.")).toBeVisible();
  await expect(other.getByText(row.merchant_reference)).toBeVisible();
  // The paid order comes with the full-resolution map, unmarked: the stored illustration, byte for byte.
  const fullLink = other.getByRole("link", { name: "Download JPG" });
  const full = await Promise.all([other.waitForEvent("download"), fullLink.click()]);
  expect(full[0].suggestedFilename()).toMatch(/-full-resolution\.jpg$/);
  const fullBytes = await (await other.request.get((await fullLink.getAttribute("href"))!)).body();
  const fullMeta = await sharp(fullBytes).metadata();
  expect(Math.max(fullMeta.width!, fullMeta.height!)).toBe(3504);
  // A PNG of the same map is offered beside it.
  const pngBytes = await (await other.request.get((await other.getByRole("link", { name: "Download PNG" }).getAttribute("href"))!)).body();
  expect(await sharp(pngBytes).metadata()).toMatchObject({ format: "png", width: fullMeta.width, height: fullMeta.height });
  expect(createHash("sha256").update(fullBytes).digest("hex"))
    .toBe(sql(`select a.sha256 from public.map_orders o join public.map_proofs p on p.id = o.proof_id join public.map_versions v on v.id = p.version_id join public.map_assets a on a.id = v.asset_id where o.id = '${row.id}'`));
  // ...but without the key, or with another order's key, it is refused with an order message.
  await other.goto(`/order/${row.id}`);
  await expect(other.locator("main [role=alert]")).toHaveText("That order could not be found. Open it from the link in your order email.");
  expect((await other.request.get(`/api/orders/${row.id}?key=${"A".repeat(32)}`)).status()).toBe(404);
  expect((await other.request.get(`/api/orders/${row.id}/download?key=${"A".repeat(32)}`)).status()).toBe(404);
  await phone.close();

  // A callback with the wrong token is refused, and the daily sweep needs the cron secret.
  expect((await page.request.post(`/api/webhooks/prodigi?order=${row.id}&token=${"0".repeat(40)}`)).status()).toBe(404);
  expect((await page.request.get("/api/cron/fulfilment")).status()).toBe(401);
  const sweep = await page.request.get("/api/cron/fulfilment", { headers: { authorization: "Bearer cron-e2e" } });
  expect(await sweep.json()).toMatchObject({ processed: 0, synced: 0 });
});

test("an order whose Prodigi price has risen is held, and a failed submission is retried", async ({ page }) => {
  await steer(page, { quoteSurchargeCents: 0 });
  const held = await checkout(page);
  // $10.80 + $8.99 quoted; a $1.10 rise is more than the $1 tolerance.
  await steer(page, { quoteSurchargeCents: 110 });
  expect((await pay(page, held)).status()).toBe(204);
  await expect.poll(() => field(held.id, "fulfilment_status"), { timeout: 30_000 }).toBe("on_hold");
  expect(await prodigiOrders(page)).toHaveLength(0);
  expect(JSON.parse(sql(`select detail from public.map_order_events where order_id = '${held.id}' and kind = 'on_hold'`)))
    .toMatchObject({ quotedItemsCents: 1080, currentItemsCents: 1190 });
  await page.goto(`/order/${held.id}`);
  await expect(page.getByText("We are checking a detail with our print partner")).toBeVisible();

  // Prodigi is briefly unavailable: the attempt is recorded and retried once it is due.
  await steer(page, { failOrders: 1 });
  const retried = await checkout(page);
  expect((await pay(page, retried)).status()).toBe(204);
  await expect.poll(() => sql(`select attempts || ' ' || (last_error is not null) from public.map_fulfilment_queue where order_id = '${retried.id}'`),
    { timeout: 30_000 }).toBe("1 true");
  expect(field(retried.id, "fulfilment_status")).toBe("queued");
  sql(`update public.map_fulfilment_queue set next_attempt_at = now() where order_id = '${retried.id}'`);
  const sweep = await page.request.get("/api/cron/fulfilment", { headers: { authorization: "Bearer cron-e2e" } });
  // At least this order (the sweep covers the whole e2e database, which other tests share).
  expect((await sweep.json()).processed).toBeGreaterThanOrEqual(1);
  expect(field(retried.id, "fulfilment_status")).toBe("submitted");
  expect(await prodigiOrders(page)).toHaveLength(1);
});
