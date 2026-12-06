import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { servicesUrl } from "./support/env.mjs";
import { finishedMap, illustrate, openStudio, resetServices, sql, toOrder, uploadSketch } from "./support/helpers";
import { emails, field, pay, prodigiOrders, type Row } from "./support/orders";

// The digital file on its own: chosen in the order form, $7, paid through Stripe Checkout with no
// delivery address (from anywhere), delivered at once as the full-resolution JPEG and PNG.

test.beforeEach(async ({ page }) => { await resetServices(page); });

test("the digital file alone: $7 at checkout, delivered at once as JPEG and PNG, nothing sent to the printer", async ({ page }) => {
  const email = `digital-${Date.now()}@example.com`;
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
  await toOrder(page);
  const order = page.getByRole("region", { name: "Order a print" });
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();
  await order.getByRole("radio", { name: "Digital file only" }).check();
  await expect(order.getByText(/The full-resolution map \(3504 × 2336 px\), without the watermark, as JPEG and PNG/)).toBeVisible();
  // No print choices, delivery or ZIP for a file.
  await expect(order.getByRole("radio", { name: "Fine art poster" })).toHaveCount(0);
  await expect(order.getByLabel("Where should we ship it? (ZIP)")).toHaveCount(0);
  await expect(order.getByTestId("order-total")).toHaveText("$7.00");
  await order.getByRole("button", { name: "Continue to checkout — $7.00" }).click();
  await page.waitForURL(/__stripe\/pay\//);

  const row = JSON.parse(sql("select row_to_json(o) from public.map_orders o order by created_at desc limit 1")) as Row;
  expect(row).toMatchObject({ status: "pending_payment", total_cents: 700 });
  expect(sql(`select q.shipping_method || ' ' || q.total_cents || ' ' || p.product from public.map_quotes q join public.map_proofs p on p.id = q.proof_id where q.id = '${row.quote_id}'`))
    .toBe("Digital 700 digital");
  const sessions = await (await page.request.get(`${servicesUrl}/__stripe/sessions`)).json() as { id: string; amount_total: number; params: Record<string, string> }[];
  const session = sessions.find(item => item.id === row.stripe_session_id)!;
  expect(session.amount_total).toBe(700);
  expect(session.params).toMatchObject({ "metadata[kind]": "digital", "line_items[0][price_data][product_data][tax_code]": "txcd_10505001",
    "line_items[0][price_data][product_data][name]": "High-resolution digital map (JPEG + PNG)" });
  expect(session.params["shipping_address_collection[allowed_countries][0]"]).toBeUndefined();
  expect(session.params["shipping_options[0][shipping_rate_data][fixed_amount][amount]"]).toBeUndefined();

  // Paid from Canada: no delivery address, delivered at once, nothing queued for Prodigi.
  expect((await pay(page, row, { email, country: "CA" })).status()).toBe(204);
  await expect.poll(() => field(row.id, "fulfilment_status"), { timeout: 15_000 }).toBe("delivered");
  expect(JSON.parse(field(row.id, "customer"))).toMatchObject({ email, address: null });
  expect([field(row.id, "status"), field(row.id, "total_cents"), field(row.id, "tax_cents")]).toEqual(["paid", "700", "42"]);
  expect(sql(`select count(*) from public.map_fulfilment_queue where order_id = '${row.id}'`)).toBe("0");
  expect(await prodigiOrders(page)).toHaveLength(0);
  await expect.poll(async () => (await emails(page)).filter(item => item.to[0] === email).map(item => item.subject))
    .toEqual([`Your map ${row.merchant_reference} is ready to download`]);
  const [sent] = (await emails(page)).filter(item => item.to[0] === email);
  expect(sent.text).toContain("Download the full-resolution JPEG and PNG, without the watermark");

  // The order page (from the email's link) offers both files, unmarked, at full resolution.
  const link = /order page: (\S+)/.exec(sent.text)![1];
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(page.getByText("Payment confirmed. Your map is ready to download below.")).toBeVisible();
  await expect(page.getByText("Digital file: full-resolution JPEG + PNG")).toBeVisible();
  await expect(page.getByText("Ready to download", { exact: true })).toBeVisible();
  for (const [name, format] of [["Download JPG", "jpeg"], ["Download PNG", "png"]] as const) {
    const href = await page.getByRole("link", { name }).getAttribute("href");
    const file = await page.request.get(href!);
    expect(file.status()).toBe(200);
    const meta = await sharp(Buffer.from(await file.body())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual([format, 3504, 2336]);
  }
});
