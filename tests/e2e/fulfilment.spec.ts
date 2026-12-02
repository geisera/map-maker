import { expect, test, type Page } from "@playwright/test";
import Stripe from "stripe";
import { servicesUrl } from "./support/env.mjs";
import { finishedMap, illustrate, openStudio, resetServices, sql, steer, uploadSketch } from "./support/helpers";

// From payment to shipped, against stand-ins for Stripe, Prodigi's sandbox, Supabase Storage and Resend.
// Stand-in cost of a 12 × 18 poster: 12 × 18 × 5 = $10.80 (+ $15 markup); Standard shipping $8.99.

test.beforeEach(async ({ page }) => { await resetServices(page); });

const order = (page: Page) => page.getByRole("region", { name: "Order a print" });
const stripe = new Stripe("sk_test_e2e");
type Row = Record<string, unknown> & { id: string; merchant_reference: string; stripe_session_id: string };

async function checkout(page: Page) {
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();
  await order(page).getByRole("combobox", { name: "Print", exact: true }).selectOption("poster");
  await order(page).getByLabel("Size").selectOption("12x18");
  await order(page).getByRole("checkbox", { name: "I approve this proof for printing." }).check();
  await order(page).getByLabel("Delivery ZIP code").fill("17101");
  await order(page).getByLabel("State").selectOption("PA");
  await order(page).getByLabel("Delivery", { exact: true }).selectOption("Standard");
  await order(page).getByRole("button", { name: "Get price" }).click();
  await order(page).getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/__stripe\/pay\//);
  return JSON.parse(sql("select row_to_json(o) from public.map_orders o order by created_at desc limit 1")) as Row;
}

// Pays the stand-in session and delivers Stripe's signed checkout.session.completed event.
async function pay(page: Page, row: Row) {
  const session = await (await page.request.post(`${servicesUrl}/__stripe/complete/${row.stripe_session_id}`, { data: {} })).json();
  const payload = JSON.stringify({ id: `evt_${Date.now()}`, object: "event", type: "checkout.session.completed", livemode: false,
    data: { object: session } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_e2e" });
  return page.request.post("/api/webhooks/stripe", { data: payload, headers: { "stripe-signature": signature, "Content-Type": "application/json" } });
}

const field = (id: string, column: string) => sql(`select ${column} from public.map_orders where id = '${id}'`);
const prodigiOrders = async (page: Page) => (await (await page.request.get(`${servicesUrl}/__prodigi/orders`)).json()) as {
  request: Record<string, unknown> & { items: { sku: string; copies: number; assets: { url: string }[] }[] };
  order: { id: string }; asset: { status: number; bytes: number; md5Matches: boolean };
}[];
const emails = async (page: Page) => (await (await page.request.get(`${servicesUrl}/__resend/emails`)).json()) as
  { subject: string; to: string[]; text: string; idempotencyKey: string }[];

test("a paid order is printed from the approved proof, sent to Prodigi once, and tracked to delivery", async ({ page }) => {
  const row = await checkout(page);
  expect((await pay(page, row)).status()).toBe(204);
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 30_000 }).toBe("submitted");

  // The customer and address come from Stripe; the print file is the proof at Prodigi's print area.
  expect(JSON.parse(field(row.id, "customer"))).toMatchObject({ name: "Ada Lovelace", email: "ada@example.com",
    address: { line1: "1 Market St", city: "Harrisburg", state: "PA", postalCode: "17101", country: "US" } });
  expect(field(row.id, "print_asset_key")).toBe(`${row.id}.jpg`);
  const event = JSON.parse(sql(`select detail from public.map_order_events where order_id = '${row.id}' and kind = 'print_file'`));
  expect(event).toMatchObject({ width: 3600, height: 5400 });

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
  expect(field(row.id, "prodigi_order_id")).toBe(sent.order.id);

  // A repeated Stripe event, and the order page, never order twice.
  expect((await pay(page, row)).status()).toBe(204);
  await page.goto(`/order/${row.id}`);
  await expect(page.getByText("Your print has been sent to our print partner.")).toBeVisible();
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
  expect(sentEmails[0].text).toContain("$34.79 for 1 × Fine art poster, 12 × 18 in");
  expect(sentEmails[1].text).toContain("tracking number 9400100000000000000000");

  // A callback with the wrong token is refused, and the daily sweep needs the cron secret.
  expect((await page.request.post(`/api/webhooks/prodigi?order=${row.id}&token=${"0".repeat(40)}`)).status()).toBe(404);
  expect((await page.request.get("/api/cron/fulfilment")).status()).toBe(401);
  const sweep = await page.request.get("/api/cron/fulfilment", { headers: { authorization: "Bearer cron-e2e" } });
  expect(await sweep.json()).toEqual({ processed: 0, synced: 0 });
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
  expect(await sweep.json()).toMatchObject({ processed: 1 });
  expect(field(retried.id, "fulfilment_status")).toBe("submitted");
  expect(await prodigiOrders(page)).toHaveLength(1);
});
