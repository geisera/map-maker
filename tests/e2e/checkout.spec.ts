import { expect, test, type Page } from "@playwright/test";
import { servicesUrl } from "./support/env.mjs";
import { alerts, finishedMap, illustrate, openStudio, resetServices, sql, steer, toOrder, uploadSketch } from "./support/helpers";

// Ordering a print in test mode, against stand-ins for Prodigi's sandbox and Stripe test mode.
// Stand-in costs: unit cost = short × long × 5 cents (+$10 canvas); Express shipping $19.99.

test.beforeEach(async ({ page }) => { await resetServices(page); });

const order = (page: Page) => page.getByRole("region", { name: "Order a print" });

async function finishedDraft(page: Page) {
  await openStudio(page);
  await uploadSketch(page);
  await illustrate(page);
  await expect(finishedMap(page)).toBeVisible({ timeout: 20_000 });
  await toOrder(page);
}

test("prices show while choosing, the proof is approved last, and checkout charges the stored quote", async ({ page }) => {
  await finishedDraft(page);
  await expect(order(page).getByText("Test mode: no real payment is taken")).toBeVisible();
  // Starting prices show before anything is chosen: posters $10.80 + $15, canvas $20.80 + $15 at 12 × 18.
  await expect(order(page).getByTestId("starting-prices")).toHaveText("Posters from $25.80 · Canvas from $35.80");
  await expect(order(page).getByText("Ordering opens once you've checked them.")).toBeVisible();
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();

  await order(page).getByRole("radio", { name: "Stretched canvas" }).check();
  await order(page).getByRole("radio", { name: "24 × 36 in" }).check();
  await order(page).getByLabel("Canvas edges").selectOption("Black");
  await expect(order(page).getByLabel(/Print proof: 36 by 24 inches/)).toBeVisible();
  await order(page).getByRole("button", { name: "One more" }).click();
  await expect(order(page).getByLabel("Copies")).toHaveValue("2");
  await order(page).getByRole("radio", { name: "Express" }).check();
  // $53.20 cost + $15.00 markup = $68.20 each; 2 × $68.20 + $19.99 Express shipping, before any ZIP or approval.
  await expect(order(page).getByTestId("order-total")).toHaveText("$156.39");
  await expect(order(page).getByText("$68.20 each")).toBeVisible();
  await expect(order(page).getByRole("radio", { name: "Express" }).locator("xpath=..")).toContainText("$19.99");
  await expect(order(page).getByText("Calculated at checkout")).toBeVisible();
  const button = order(page).getByRole("button", { name: "Continue to checkout — $156.39" });
  await expect(button).toBeVisible();
  // Until the ZIP and approval are in, the button says what is missing and nothing is stored.
  await expect(order(page).getByText("Enter your ZIP code.")).toBeVisible();
  await expect(order(page).getByText("Approve the proof above the button.")).toBeVisible();
  await button.click();
  await expect(order(page).getByLabel("Where should we ship it? (ZIP)")).toBeFocused();
  const draft = await (await page.request.get("/api/projects")).json();
  expect(sql(`select count(*) from public.map_proofs where project_id = '${draft.draft.id}'`)).toBe("0");

  // The state comes from the ZIP code.
  await order(page).getByLabel("Where should we ship it? (ZIP)").fill("17101");
  await expect(order(page).getByText("Pennsylvania ✓")).toBeVisible();
  await order(page).getByRole("checkbox", { name: "Looks good, print it exactly as shown." }).check();
  await expect(order(page).getByText("Enter your ZIP code.")).toHaveCount(0);
  await button.click();
  await page.waitForURL(/__stripe\/pay\//);
  await expect(page.getByText("Total $156.39")).toBeVisible();

  const quote = JSON.parse(sql("select row_to_json(q) from public.map_quotes q order by created_at desc limit 1"));
  expect(quote).toMatchObject({ destination_postal_code: "17101", destination_state: "PA", shipping_method: "Express", total_cents: 15639 });
  expect(quote.supplier_quote.request).toMatchObject({ shippingMethod: "Express", destinationCountryCode: "US", currencyCode: "USD",
    items: [{ sku: "GLOBAL-CAN-24X36", copies: 2, attributes: { wrap: "Black" } }] });
  const proof = JSON.parse(sql("select row_to_json(p) from public.map_proofs p order by approved_at desc limit 1"));
  expect(proof.sku).toBe("GLOBAL-CAN-24X36");
  expect(proof.attributes).toEqual({ wrap: "Black" });
  expect(proof.transform).toMatchObject({ orientation: "landscape", trimIn: { width: 36, height: 24 }, printAreaPx: { width: 10800, height: 7200 }, sizing: "fillPrintArea" });
  expect(proof.output_sha256).toBe(sql(`select a.sha256 from public.map_versions v join public.map_assets a on a.id = v.asset_id where v.id = '${proof.version_id}'`));

  const stored = JSON.parse(sql("select row_to_json(o) from public.map_orders o order by created_at desc limit 1"));
  expect(stored).toMatchObject({ status: "pending_payment", currency: "USD", total_cents: 15639 });
  expect(stored.merchant_reference).toMatch(/^MMA-[0-9A-F]{12}$/);
  // The full-resolution file waits until the order is paid.
  expect((await page.request.get(`/api/orders/${stored.id}/download`)).status()).toBe(409);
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

  // Returning from Stripe without paying keeps the draft and the ZIP; the order page shows the pending order.
  await page.goto("/create?checkout=cancelled");
  await expect(page.getByText("Checkout was cancelled.")).toBeVisible();
  await expect(order(page).getByLabel("Where should we ship it? (ZIP)")).toHaveValue("17101");
  await page.goto(`/order/${stored.id}`);
  await expect(page.getByText(stored.merchant_reference)).toBeVisible();
  await expect(page.getByText("2 × Stretched canvas, 24 × 36 in")).toBeVisible();
  await expect(page.getByText("We are confirming your payment")).toBeVisible();
});

test("changing the print withdraws the approval, a ZIP in another state is refused, and unavailable prints are refused", async ({ page }) => {
  await finishedDraft(page);
  await page.getByRole("checkbox", { name: "I checked the place names" }).check();
  const approval = order(page).getByRole("checkbox", { name: "Looks good, print it exactly as shown." });
  await order(page).getByRole("radio", { name: "Fine art poster" }).check();
  await order(page).getByLabel("Where should we ship it? (ZIP)").fill("17101");
  await approval.check();
  await order(page).getByRole("radio", { name: "12 × 18 in" }).check();
  await expect(approval).not.toBeChecked();
  await expect(order(page).getByText("Size changed, please re-approve the proof.")).toBeVisible();

  // A state picked by hand must match the ZIP code.
  await order(page).getByRole("button", { name: "Change" }).click();
  await order(page).getByLabel("State").selectOption("NY");
  await approval.check();
  await expect(order(page).getByTestId("order-total")).toHaveText("$34.79");
  await order(page).getByRole("button", { name: "Continue to checkout — $34.79" }).click();
  await expect(alerts(page)).toHaveText("That ZIP code is in Pennsylvania, not New York.");

  await steer(page, { unavailableSkus: ["GLOBAL-CAN-12X18"] });
  await order(page).getByRole("radio", { name: "Stretched canvas" }).check();
  await expect(alerts(page)).toHaveText("This print isn't available right now. Choose another size or option.");
  await expect(order(page).getByRole("button", { name: "Continue to checkout", exact: true })).toBeVisible();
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
