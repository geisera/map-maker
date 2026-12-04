import assert from "node:assert/strict";
import test from "node:test";
import { adminPassword, adminToken, clientHash, passwordMatches, sameOrigin, validAdminToken } from "../src/lib/admin-auth.ts";
import { composeEmail, sendAdminAlert } from "../src/lib/email.ts";

test("admin sessions are signed, expire after 12 hours, and end when the password changes", () => {
  assert.equal(adminPassword({ ADMIN_PASSWORD: "short" }), null);
  assert.equal(adminPassword({}), null);
  assert.equal(adminPassword({ ADMIN_PASSWORD: "  a-long-password  " }), "a-long-password");
  const now = Date.parse("2026-12-02T12:00:00Z");
  const token = adminToken("a-long-password", now);
  assert.ok(validAdminToken("a-long-password", token, now));
  assert.ok(validAdminToken("a-long-password", token, now + 11.9 * 3600 * 1000));
  assert.ok(!validAdminToken("a-long-password", token, now + 12 * 3600 * 1000));
  assert.ok(!validAdminToken("another-password", token, now));
  const [expires, signature] = token.split(".");
  assert.ok(!validAdminToken("a-long-password", `${Number(expires) + 3600}.${signature}`, now));
  assert.ok(!validAdminToken("a-long-password", "garbage", now));
  assert.ok(!validAdminToken(null, token, now));
  assert.ok(passwordMatches("a-long-password", "a-long-password"));
  assert.ok(!passwordMatches("a-long-password", "a-long-passwore"));
  assert.ok(!passwordMatches("a-long-password", undefined));
});

test("admin changes must come from the same origin, and client addresses are stored hashed", () => {
  const request = (origin, forwarded) => new Request("https://shop.test/api/admin/orders/x/actions", {
    method: "POST", headers: { ...(origin ? { origin } : {}), ...(forwarded ? { "x-forwarded-for": forwarded } : {}) } });
  assert.ok(sameOrigin(request("https://shop.test")));
  assert.ok(!sameOrigin(request("https://evil.test")));
  assert.ok(!sameOrigin(request(null)));
  const hash = clientHash(request(null, "203.0.113.9, 10.0.0.1"), "a-long-password");
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.ok(!hash.includes("203"));
  assert.equal(hash, clientHash(request(null, "203.0.113.9"), "a-long-password"));
  assert.notEqual(hash, clientHash(request(null, "203.0.113.9"), "another-password"));
});

test("the refund email states the amount, and alerts are skipped without ADMIN_EMAIL", async () => {
  const refunded = composeEmail("refunded", { id: "o1", reference: "MMA-ABC", to: "a@b.test", name: "Ada", totalCents: 3479, currency: "USD",
    description: "1 × Fine art poster, 12 × 18 in", refundedCents: 3479 }, null);
  assert.equal(refunded.subject, "Your print order MMA-ABC has been cancelled and refunded");
  assert.match(refunded.text, /refunded \$34\.79 to your original payment method/);
  assert.equal(await sendAdminAlert({ id: "o1", reference: "MMA-ABC" }, "Order on hold", ["x"], {}), "skipped");
});

test("Prodigi's charges are read into invoice, items, tax and total, and the margin nets out refunds", async () => {
  const { readCharges } = await import("../src/lib/prodigi.ts");
  const { margin } = await import("../src/lib/charges.ts");
  assert.deepEqual(readCharges({ id: "ord_1" }), []);
  const charges = readCharges({ id: "ord_1", charges: [{
    id: "chg_1", prodigiInvoiceNumber: "INV-42", totalCost: { amount: "38.98", currency: "USD" }, totalTax: { amount: "0.00", currency: "USD" },
    items: [{ id: "a", description: "Poster", itemSku: "GLOBAL-FAP-16X24", cost: { amount: "29.99", currency: "USD" } },
      { id: "b", description: "Shipping", cost: { amount: "8.99", currency: "USD" } }, { id: "c", description: "Odd", cost: { amount: "n/a" } }],
  }, { id: "chg_2", prodigiInvoiceNumber: "", totalCost: { amount: 5, currency: "USD" } }] });
  assert.equal(charges.length, 2);
  assert.deepEqual(charges[0], { id: "chg_1", invoiceNumber: "INV-42", currency: "USD", totalCents: 3898, taxCents: 0, items: [
    { id: "a", description: "Poster", sku: "GLOBAL-FAP-16X24", shipmentId: null, costCents: 2999 },
    { id: "b", description: "Shipping", sku: null, shipmentId: null, costCents: 899 },
    { id: "c", description: "Odd", sku: null, shipmentId: null, costCents: 0 }] });
  assert.equal(charges[1].invoiceNumber, null);
  assert.equal(charges[1].totalCents, 500);

  const order = { total_cents: 6000, tax_cents: 360, refunded_cents: 0, currency: "usd" };
  assert.deepEqual(margin(order, charges), { billed: 4398, received: 6000, margin: 1602 });
  assert.deepEqual(margin({ ...order, refunded_cents: 6360 }, charges), { billed: 4398, received: 0, margin: -4398 });
  assert.equal(margin(order, []), null);
  assert.equal(margin(order, [{ ...charges[0], currency: "GBP" }]), null);
});

test("the catalogue check covers every product, size and option the site offers", async () => {
  const { catalogueLines } = await import("../src/lib/catalogue-check.ts");
  const lines = catalogueLines();
  assert.equal(lines.length, 12);
  assert.equal(lines.some(line => line.sku.startsWith("GLOBAL-CFPM")), false);
  assert.deepEqual(lines.filter(line => line.key === "poster").map(line => line.sku), ["GLOBAL-FAP-12X18", "GLOBAL-FAP-16X24", "GLOBAL-FAP-24X36"]);
  const canvas = lines.find(line => line.sku === "GLOBAL-CAN-16X24" && line.option === "MirrorWrap");
  assert.deepEqual(canvas.attributes, { wrap: "MirrorWrap" });
  assert.deepEqual(canvas.label, { product: "Stretched canvas", size: "16 × 24 in", option: "Mirrored image" });
});

test("the print preview maps squares of the print back onto the map and reports the enlargement", async () => {
  const { previewTransform, cropRect, sourceRegion, enlargement } = await import("../src/lib/print-preview.ts");
  // A 3504 × 2336 landscape map at 16 × 24 in: 7200 × 4800 px at 300 dpi, nothing cropped.
  const transform = previewTransform({ width: 3504, height: 2336 }, "poster", "16x24");
  assert.deepEqual(transform.printAreaPx, { width: 7200, height: 4800 });
  assert.deepEqual(enlargement(transform), { printPx: { width: 7200, height: 4800 }, sourceDpi: 146, factor: 2.05 });
  assert.equal(enlargement(previewTransform({ width: 3504, height: 2336 }, "poster", "24x36")).sourceDpi, 97);
  // A 3-inch square in the middle, and one pushed against the corner, stay inside the print.
  assert.deepEqual(cropRect(transform, 0.5, 0.5, 3), { left: 3150, top: 1950, width: 900, height: 900 });
  assert.deepEqual(cropRect(transform, 1, 0, 3), { left: 6300, top: 0, width: 900, height: 900 });
  assert.deepEqual(sourceRegion(transform, { left: 3150, top: 1950, width: 900, height: 900 }), { left: 1533, top: 949, width: 438, height: 438 });
  // The approved proof's transform is used when it is for the same map and size.
  const approved = { ...transform, printAreaPx: { width: 7216, height: 4812 } };
  assert.equal(previewTransform({ width: 3504, height: 2336 }, "poster", "16x24", approved), approved);
  assert.notEqual(previewTransform({ width: 3504, height: 2336 }, "poster", "24x36", approved), approved);
});
