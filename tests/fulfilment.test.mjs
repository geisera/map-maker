import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import { customerFrom } from "../src/lib/customer.ts";
import { composeEmail } from "../src/lib/email.ts";
import { callbackToken, maxAttempts, needsAttention, nextStatus, retryAt, validCallbackToken } from "../src/lib/fulfilment.ts";
import { PrintFileMismatch, renderPrintFile } from "../src/lib/print-file.ts";
import { orderRequest, readOrder, SupplierUnavailable } from "../src/lib/prodigi.ts";
import { proofTransform } from "../src/lib/proof.ts";
import { carrierLabel, trackingLink } from "../src/lib/shipping.ts";

const illustration = new Uint8Array(readFileSync("tests/e2e/fixtures/illustration.jpg"));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("the print file is the proof's crop resized to the print area at 300 dpi", async () => {
  // A 1024 × 1536 portrait on a 12 × 18 print area scaled down for speed.
  const transform = proofTransform(1024, 1536, "poster", "12x18", { width: 600, height: 900 });
  const file = await renderPrintFile(illustration, sha(illustration), transform);
  const meta = await sharp(file.bytes).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format, meta.density, meta.space], [600, 900, "jpeg", 300, "srgb"]);
  assert.equal(file.md5, createHash("md5").update(file.bytes).digest("hex"));
  // A landscape print of a portrait image crops the top and bottom.
  const wide = { ...transform, crop: { x: 0, y: 0.25, width: 1, height: 0.5 }, printAreaPx: { width: 300, height: 200 } };
  assert.deepEqual((await renderPrintFile(illustration, sha(illustration), wide)).region, { left: 0, top: 384, width: 1024, height: 768 });
  await assert.rejects(renderPrintFile(illustration, "0".repeat(64), transform), PrintFileMismatch);
  await assert.rejects(renderPrintFile(illustration, sha(illustration), { ...transform, sourcePx: { width: 1536, height: 1024 } }), PrintFileMismatch);
});

const recipient = {
  name: "Ada Lovelace", email: "ada@example.com", phoneNumber: null,
  address: { line1: "1 Market St", line2: null, postalOrZipCode: "17101", countryCode: "US", townOrCity: "Harrisburg", stateOrCounty: "PA" },
};

test("Prodigi orders carry the merchant reference as idempotency key and the print file with its checksum", () => {
  const request = orderRequest({
    orderId: "o1", merchantReference: "MMA-ABC", sku: "GLOBAL-CAN-24X36", copies: 2, attributes: { wrap: "Black" },
    shippingMethod: "Express", assetUrl: "https://files.test/p.jpg", assetMd5: "abc", recipient, callbackUrl: "https://app.test/cb",
  });
  assert.deepEqual(request, {
    merchantReference: "MMA-ABC", idempotencyKey: "MMA-ABC", shippingMethod: "Express", callbackUrl: "https://app.test/cb", recipient,
    items: [{ merchantReference: "MMA-ABC-1", sku: "GLOBAL-CAN-24X36", copies: 2, sizing: "fillPrintArea", attributes: { wrap: "Black" },
      assets: [{ printArea: "default", url: "https://files.test/p.jpg", md5Hash: "abc" }] }],
    metadata: { orderId: "o1" },
  });
});

test("Prodigi order stages and shipments map to the app's fulfilment states", () => {
  assert.equal(readOrder({ id: "ord_1", status: { stage: "InProgress", details: { downloadAssets: "NotStarted" } } }).stage, "submitted");
  assert.equal(readOrder({ id: "ord_1", status: { stage: "InProgress", details: { downloadAssets: "Complete", inProduction: "InProgress" } } }).stage, "in_production");
  assert.equal(readOrder({ id: "ord_1", status: { stage: "Cancelled" } }).stage, "cancelled");
  const shipped = readOrder({ id: "ord_1", status: { stage: "Complete", issues: [{ errorCode: "items.assets.failedToDownload", description: "Retry" }] },
    shipments: [{ id: "shp_1", status: "Shipped", carrier: { name: "USPS", service: "Priority" }, tracking: { number: "9400", url: "https://t.test/9400" }, dispatchDate: "2026-12-03T10:00:00Z" }] });
  assert.deepEqual(shipped, { stage: "shipped", issues: ["items.assets.failedToDownload: Retry"], shipments: [
    { id: "shp_1", carrier: "USPS", service: "Priority", trackingNumber: "9400", trackingUrl: "https://t.test/9400", dispatchedAt: "2026-12-03T10:00:00Z", status: "Shipped" },
  ] });
  assert.equal(readOrder({ id: "ord_1", status: { stage: "InProgress" }, shipments: [{ id: "s", status: "Shipped" }] }).stage, "shipped");
  assert.throws(() => readOrder({}), SupplierUnavailable);
  // Statuses never move backwards.
  assert.equal(nextStatus("shipped", "in_production"), "shipped");
  assert.equal(nextStatus("queued", "submitted"), "submitted");
  assert.equal(nextStatus("in_production", "cancelled"), "cancelled");
});

test("retries back off and callbacks need the order's token", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(n => (retryAt(n, now).getTime() - now) / 60000), [5, 30, 120, 360, 720, 720]);
  assert.equal(maxAttempts, 6);
  const config = { prodigiKey: "test_key" };
  const token = callbackToken(config, "11111111-1111-4111-8111-111111111111");
  assert.match(token, /^[0-9a-f]{40}$/);
  assert.ok(validCallbackToken(config, "11111111-1111-4111-8111-111111111111", token));
  assert.ok(!validCallbackToken(config, "22222222-2222-4222-8222-222222222222", token));
  assert.ok(!validCallbackToken({ prodigiKey: "other" }, "11111111-1111-4111-8111-111111111111", token));
  assert.ok(!validCallbackToken(config, "11111111-1111-4111-8111-111111111111", ""));
});

test("viewing an order runs a due retry or refreshes a stale Prodigi status", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  const paid = { status: "paid", fulfilment_status: "queued", fulfilment_updated_at: null };
  const due = { done_at: null, next_attempt_at: "2026-12-02T11:00:00Z", locked_until: null };
  assert.equal(needsAttention(paid, due, now), "fulfil");
  assert.equal(needsAttention(paid, { ...due, locked_until: "2026-12-02T12:05:00Z" }, now), null);
  assert.equal(needsAttention(paid, { ...due, next_attempt_at: "2026-12-02T12:30:00Z" }, now), null);
  assert.equal(needsAttention({ ...paid, status: "pending_payment" }, due, now), null);
  const submitted = { status: "paid", fulfilment_status: "submitted", fulfilment_updated_at: "2026-12-02T10:00:00Z" };
  assert.equal(needsAttention(submitted, { ...due, done_at: "x" }, now), "sync");
  assert.equal(needsAttention({ ...submitted, fulfilment_updated_at: "2026-12-02T11:30:00Z" }, null, now), null);
  assert.equal(needsAttention({ ...submitted, fulfilment_status: "shipped" }, null, now), null);
});

test("the Stripe delivery address becomes the Prodigi recipient's details", () => {
  const session = {
    customer_details: { email: "ada@example.com", phone: null },
    collected_information: { shipping_details: { name: "Ada Lovelace", address: {
      line1: "1 Market St", line2: "Apt 2", city: "Harrisburg", state: "PA", postal_code: "17101", country: "US" } } },
  };
  assert.deepEqual(customerFrom(session), { name: "Ada Lovelace", email: "ada@example.com", phone: null,
    address: { line1: "1 Market St", line2: "Apt 2", city: "Harrisburg", state: "PA", postalCode: "17101", country: "US" } });
  assert.equal(customerFrom({ ...session, collected_information: { shipping_details: { name: "Ada", address: { line1: "1 Market St", country: "US" } } } }), null);
  assert.equal(customerFrom({}), null);
});

test("order emails name the order, its total and tracking, and escape customer text", () => {
  const order = { id: "o1", reference: "MMA-ABC", to: "ada@example.com", name: "Ada <b>Lovelace</b>", totalCents: 15639, currency: "USD",
    description: "2 × Stretched canvas, 24 × 36 in" };
  const confirmed = composeEmail("confirmed", order, "https://app.test", { SUPABASE_SERVICE_ROLE_KEY: "service-key" });
  assert.equal(confirmed.subject, "Your print order MMA-ABC is confirmed");
  assert.match(confirmed.text, /\$156\.39 for 2 × Stretched canvas, 24 × 36 in/);
  assert.match(confirmed.text, /Order status: https:\/\/app\.test\/order\/o1\?key=/);
  assert.match(confirmed.html, /Hello Ada &lt;b&gt;Lovelace&lt;\/b&gt;,|Hello Ada,/);
  assert.ok(!confirmed.html.includes("<b>"));
  assert.match(composeEmail("confirmed", order, "https://app.test", {}).text, /Order status: https:\/\/app\.test\/order\/o1$/m);
  const shipped = composeEmail("shipped", { ...order, shipments: [{ id: "s", carrier: "USPS", service: "Priority", trackingNumber: "9400", trackingUrl: "https://t.test/9400", dispatchedAt: null, status: "Shipped" }] }, null);
  assert.equal(shipped.subject, "Your print order MMA-ABC has shipped");
  assert.match(shipped.text, /USPS Priority: tracking number 9400 \(https:\/\/t\.test\/9400\)/);
  assert.ok(!shipped.text.includes("Order status:"));
  assert.match(composeEmail("problem", { ...order, problem: "Our print partner cancelled it." }, null).text, /could not complete .* Our print partner cancelled it\./);
});

test("a carrier name repeated in the service is shown once", () => {
  assert.equal(carrierLabel("Direct Link", "Direct Link Level 3"), "Direct Link Level 3");
  assert.equal(carrierLabel("USPS", "Priority Mail"), "USPS Priority Mail");
  assert.equal(carrierLabel("UPS", null), "UPS");
  assert.equal(carrierLabel(null, "Ground"), "Ground");
  assert.equal(carrierLabel(null, null), "Carrier");
});

test("order links carry a key that opens only that order", async () => {
  const { orderKey, orderUrl, validOrderKey } = await import("../src/lib/order-link.ts");
  const env = { SUPABASE_SERVICE_ROLE_KEY: "service-key" };
  const id = "11111111-1111-4111-8111-111111111111";
  const key = orderKey(id, env);
  assert.match(key, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(orderUrl("https://shop.test/", id, env), `https://shop.test/order/${id}?key=${key}`);
  assert.ok(validOrderKey(id, key, env));
  assert.ok(!validOrderKey("22222222-2222-4222-8222-222222222222", key, env));
  assert.ok(!validOrderKey(id, key, { SUPABASE_SERVICE_ROLE_KEY: "other" }));
  assert.ok(!validOrderKey(id, null, env));
  assert.ok(!validOrderKey(id, key.slice(1), env));
  // A dedicated secret takes precedence.
  assert.notEqual(orderKey(id, { ...env, ORDER_LINK_SECRET: "dedicated" }), key);
  // Setting it keeps links signed before it working; new links use it. Changing it later keeps the
  // previous secret's links working through ORDER_LINK_SECRET_PREVIOUS.
  const dedicated = { ...env, ORDER_LINK_SECRET: "dedicated" };
  assert.ok(validOrderKey(id, key, dedicated));
  assert.ok(validOrderKey(id, orderKey(id, dedicated), dedicated));
  const rotated = { ...env, ORDER_LINK_SECRET: "next", ORDER_LINK_SECRET_PREVIOUS: "dedicated" };
  assert.ok(validOrderKey(id, orderKey(id, dedicated), rotated));
  assert.ok(!validOrderKey(id, key, rotated));
  // Emails link to the keyed address.
  assert.match(composeEmail("confirmed", { id, reference: "MMA-ABC", to: "a@b.test", name: "Ada", totalCents: 100, currency: "USD", description: "x" },
    "https://shop.test", env).text, new RegExp(`Order status: https://shop\\.test/order/${id}\\?key=${key}`));
});

test("the packing slip wraps text to its columns and goes with the Prodigi order only when there is one", async () => {
  const { wrap, slipSvg, slipSize } = await import("../src/lib/packing-slip.ts");
  const { orderRequest } = await import("../src/lib/prodigi.ts");
  assert.deepEqual(wrap("one two three four five six", 260, 40), ["one two three", "four five six"]);
  const base = { merchantReference: "MMA-0123456789AB", sku: "GLOBAL-FAP-12X18", copies: 1, attributes: {}, shippingMethod: "Standard",
    assetUrl: "https://x.test/a.jpg", assetMd5: "0".repeat(32), recipient: {}, callbackUrl: null, orderId: "o" };
  assert.equal("branding" in orderRequest(base), false);
  assert.deepEqual(orderRequest({ ...base, packingSlipUrl: "https://x.test/s.jpg" }).branding, { packing_slip_bw: { url: "https://x.test/s.jpg" } });

  const svg = await slipSvg({ reference: "MMA-0123456789AB", printedOn: new Date("2026-12-04T15:00:00Z"), title: "Emberfall & <Ash>", subtitle: "",
    styleName: "Loremaster’s Ink", product: "canvas", productLabel: "Stretched canvas", sizeLabel: "16 × 24 in", optionName: "Canvas edges",
    optionLabel: "Black", copies: 2, edition: 3, thumbnail: null, appUrl: "https://worldbuildermaps.com" });
  assert.match(svg, new RegExp(`width="${slipSize.width}" height="${slipSize.height}"`));
  for (const text of ["Emberfall &amp; &lt;Ash&gt;", "Rendered in Loremaster’s Ink", "Printed December 4, 2026", "No. 3", "Canvas edges", "Black",
    "MMA-0123456789AB", "worldbuildermaps.com/feedback", "worldbuildermaps.com/account", "ready to hang", "#WorldbuilderMaps"])
    assert.ok(svg.includes(text), text);
  assert.ok(!svg.includes("$"), "no prices on the slip");
});

test("tracking links go to each carrier's standard tracking page, keeping Prodigi's link for other carriers", () => {
  const usps = "https://tools.usps.com/go/TrackConfirmAction?qtc_tLabels1=9205590415242401148237";
  assert.equal(trackingLink("USPS", "9205 5904 1524 2401 1482 37", usps), "https://tools.usps.com/tracking/9205590415242401148237");
  assert.equal(trackingLink("Unknown carrier", "9205590415242401148237", "https://tools.usps.com/go/TrackConfirmAction?qtc_tLabels1=9205590415242401148237"), "https://tools.usps.com/tracking/9205590415242401148237");
  assert.equal(trackingLink("UPS", "1Z999AA10123456784", null), "https://www.ups.com/track?tracknum=1Z999AA10123456784");
  assert.equal(trackingLink("FedEx", "123456789012", null), "https://www.fedex.com/fedextrack/?trknbr=123456789012");
  assert.equal(trackingLink("Direct Link", "DL123456", "https://tracking.example/DL123456"), "https://tracking.example/DL123456");
  assert.equal(trackingLink("USPS", null, usps), usps);
  assert.equal(trackingLink("Other", "X1", "javascript:alert(1)"), null);
});

test("admin order searches keep only what an order number can hold", async () => {
  const { orderSearch, exactReference } = await import("../src/lib/order-search.ts");
  assert.equal(orderSearch("mma-77924e"), "77924E");
  assert.equal(orderSearch(" MMA 7792 "), "7792");
  assert.equal(orderSearch("77924E9E3215"), "77924E9E3215");
  assert.equal(orderSearch("*"), null);
  assert.equal(orderSearch("abc,def"), null);
  assert.equal(orderSearch(""), null);
  assert.equal(exactReference("mma-77924e9e3215"), "MMA-77924E9E3215");
  assert.equal(exactReference("77924e"), null);
});
