import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { alerts, finishedMap, illustrate, openStudio, resetServices, sql, steer, uploadSketch } from "./support/helpers";

// Ordering a print in test mode, against stand-ins for Prodigi's sandbox and Stripe test mode.
// Stand-in costs: unit cost = short × long × 5 cents (+$20 framed, +$10 canvas); Express shipping $19.99.

test.beforeEach(async ({ page }) => { await resetServices(page); });

const order = (page: Page) => page.getByRole("region", { name: "Order a print" });

async function finishedDraft(page: Page) {
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
}

test("a reviewed map can be proofed, priced and sent to checkout", async ({ page }) => {
  await finishedDraft(page);
  await expect(order(page).getByText("Test mode: no real payment is taken")).toBeVisible();
  await expect(order(page).getByText("Check the place names against your sketch before ordering a print.")).toBeVisible();
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();

  await order(page).getByRole("combobox", { name: "Print", exact: true }).selectOption("canvas");
  await order(page).getByLabel("Size").selectOption("24x36");
  await order(page).getByLabel("Canvas edges").selectOption("Black");
  await expect(order(page).getByLabel(/Print proof: 24 by 36 inches/)).toBeVisible();
  const approval = order(page).getByRole("checkbox", { name: "I approve this proof for printing." });
  await approval.check();
  await expect(approval).toBeChecked();

  // The ZIP code and state come first and are kept with the quote.
  await expect(order(page).getByRole("button", { name: "Get price" })).toBeDisabled();
  await order(page).getByLabel("Delivery ZIP code").fill("17101");
  await order(page).getByLabel("State").selectOption("PA");
  await order(page).getByLabel("Copies").fill("2");
  await order(page).getByLabel("Delivery", { exact: true }).selectOption("Express");
  await order(page).getByRole("button", { name: "Get price" }).click();
  // $53.20 cost + $15.00 markup = $68.20 each; 2 × $68.20 + $19.99 shipping.
  await expect(order(page).getByText("$156.39")).toBeVisible();
  await expect(order(page).getByText("Sales tax, where it applies, is added at checkout.")).toBeVisible();
  await expect(order(page).getByText("$136.40")).toBeVisible();
  await expect(order(page).getByText("$19.99")).toBeVisible();
  await expect(order(page).getByText("Priced for delivery to 17101, PA.")).toBeVisible();
  const quote = JSON.parse(sql("select row_to_json(q) from public.map_quotes q order by created_at desc limit 1"));
  expect(quote).toMatchObject({ destination_postal_code: "17101", destination_state: "PA", shipping_method: "Express", total_cents: 15639 });
  expect(quote.supplier_quote.request).toMatchObject({ shippingMethod: "Express", destinationCountryCode: "US", currencyCode: "USD",
    items: [{ sku: "GLOBAL-CAN-24X36", copies: 2, attributes: { wrap: "Black" } }] });

  const proof = JSON.parse(sql("select row_to_json(p) from public.map_proofs p order by approved_at desc limit 1"));
  expect(proof.sku).toBe("GLOBAL-CAN-24X36");
  expect(proof.attributes).toEqual({ wrap: "Black" });
  expect(proof.transform).toMatchObject({ orientation: "portrait", trimIn: { width: 24, height: 36 }, printAreaPx: { width: 7200, height: 10800 }, sizing: "fillPrintArea" });
  expect(proof.output_sha256).toBe(sql(`select a.sha256 from public.map_versions v join public.map_assets a on a.id = v.asset_id where v.id = '${proof.version_id}'`));

  await order(page).getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/__stripe\/pay\//);
  await expect(page.getByText("Total $156.39")).toBeVisible();

  const stored = JSON.parse(sql("select row_to_json(o) from public.map_orders o order by created_at desc limit 1"));
  expect(stored).toMatchObject({ status: "pending_payment", currency: "USD", total_cents: 15639 });
  expect(stored.merchant_reference).toMatch(/^MMA-[0-9A-F]{12}$/);
  const sessions = await (await page.request.get(`${servicesUrl}/__stripe/sessions`)).json();
  const session = sessions.find((item: { id: string }) => item.id === stored.stripe_session_id);
  expect(session.amount_total).toBe(15639);
  expect(session.client_reference_id).toBe(stored.id);
  expect(session.params).toMatchObject({
    mode: "payment", currency: "usd",
    "line_items[0][quantity]": "2", "line_items[0][price_data][unit_amount]": "6820",
    "shipping_options[0][shipping_rate_data][fixed_amount][amount]": "1999",
    "shipping_address_collection[allowed_countries][0]": "US",
    "automatic_tax[enabled]": "true",
    "line_items[0][price_data][tax_behavior]": "exclusive",
    "line_items[0][price_data][product_data][tax_code]": "txcd_99999999",
    "shipping_options[0][shipping_rate_data][tax_behavior]": "exclusive",
    "shipping_options[0][shipping_rate_data][tax_code]": "txcd_92010001",
    "metadata[order_id]": stored.id,
  });

  // Returning from Stripe without paying keeps the draft; the order page shows the pending order.
  await page.goto("/create?checkout=cancelled");
  await expect(page.getByText("Checkout was cancelled.")).toBeVisible();
  await page.goto(`/order/${stored.id}`);
  await expect(page.getByText(stored.merchant_reference)).toBeVisible();
  await expect(page.getByText("2 × Stretched canvas, 24 × 36 in")).toBeVisible();
  await expect(page.getByText("We are confirming your payment")).toBeVisible();
});

test("changing the print withdraws the approval, and unavailable prints are refused", async ({ page }) => {
  await finishedDraft(page);
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();
  const approval = order(page).getByRole("checkbox", { name: "I approve this proof for printing." });
  await order(page).getByRole("combobox", { name: "Print", exact: true }).selectOption("poster");
  await approval.check();
  await expect(order(page).getByRole("button", { name: "Get price" })).toBeVisible();
  await order(page).getByLabel("Size").selectOption("12x18");
  await expect(approval).not.toBeChecked();
  await expect(order(page).getByRole("button", { name: "Get price" })).toHaveCount(0);

  await steer(page, { unavailableSkus: ["GLOBAL-CFPM-12X18"] });
  await order(page).getByRole("combobox", { name: "Print", exact: true }).selectOption("framed");
  await approval.check();
  await expect(alerts(page)).toHaveText("This print isn't available right now. Choose another size or option.");
  await expect(approval).not.toBeChecked();
});

test("the server refuses a proof for a map whose place names were not checked", async ({ page }) => {
  await finishedDraft(page);
  const draft = await (await page.request.get("/api/projects")).json();
  const response = await page.request.post("/api/proofs", { data: {
    projectId: draft.draft.id, versionId: draft.draft.versions[0].id, approved: true,
    selection: { product: "poster", size: "16x24", option: null },
  } });
  expect(response.status()).toBe(409);
  expect((await response.json()).error).toBe("Check the place names against your sketch before ordering a print.");
});
