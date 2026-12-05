import assert from "node:assert/strict";
import test from "node:test";
import { addDays, easternDay, easternMidnight, isDay, presetRange } from "../src/lib/eastern-dates.ts";
import { orderTotals, ordersCsv, readOrderQuery } from "../src/lib/order-report.ts";

test("New York days start at local midnight, through daylight saving time", () => {
  assert.equal(easternMidnight("2026-12-05").toISOString(), "2026-12-05T05:00:00.000Z");
  assert.equal(easternMidnight("2026-07-04").toISOString(), "2026-07-04T04:00:00.000Z");
  assert.equal(easternMidnight("2026-03-08").toISOString(), "2026-03-08T05:00:00.000Z");
  assert.equal(easternMidnight("2026-11-01").toISOString(), "2026-11-01T04:00:00.000Z");
  assert.equal(easternDay(new Date("2026-12-06T04:30:00Z")), "2026-12-05");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.ok(isDay("2026-02-28"));
  assert.ok(!isDay("2026-02-30"));
  assert.ok(!isDay("12/05/2026"));
});

test("date range presets count whole days up to today", () => {
  const today = "2026-12-05";
  assert.deepEqual(presetRange("today", today), { from: today, to: today });
  assert.deepEqual(presetRange("last7", today), { from: "2026-11-29", to: today });
  assert.deepEqual(presetRange("last30", today), { from: "2026-11-06", to: today });
  assert.deepEqual(presetRange("thisMonth", today), { from: "2026-12-01", to: today });
  assert.deepEqual(presetRange("lastMonth", today), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(presetRange("lastMonth", "2026-01-15"), { from: "2025-12-01", to: "2025-12-31" });
  assert.deepEqual(presetRange("thisQuarter", today), { from: "2026-10-01", to: today });
  assert.deepEqual(presetRange("thisYear", today), { from: "2026-01-01", to: today });
  assert.equal(presetRange("all", today), null);
});

test("an admin order query reads its range as whole New York days on the date paid", () => {
  const query = readOrderQuery(new URLSearchParams({ filter: "all", from: "2026-11-01", to: "2026-11-30", sort: "asc" }));
  assert.deepEqual(query, { sort: "asc", filter: "all", paidFrom: new Date("2026-11-01T04:00:00Z"), paidBefore: new Date("2026-12-01T05:00:00Z") });
  assert.ok("error" in readOrderQuery(new URLSearchParams({ from: "2026-12-05", to: "2026-12-01" })));
  assert.ok("error" in readOrderQuery(new URLSearchParams({ from: "yesterday" })));
  assert.ok("error" in readOrderQuery(new URLSearchParams({ search: "*" })));
});

const order = (fields) => ({ id: "x", merchant_reference: "MMA-0123456789AB", status: "paid", fulfilment_status: "shipped", currency: "USD",
  total_cents: 4131, tax_cents: 264, refunded_cents: 0, created_at: "2026-12-03T22:32:52Z", paid_at: "2026-12-03T22:33:19Z",
  customer: { name: "Ada Lovelace", email: "ada@example.com" }, stripe_session_id: "cs_live_1",
  map_quotes: { copies: 1, unit_cost_cents: 1631, shipping_cost_cents: 900, shipping_method: "Standard" },
  map_proofs: { product: "poster", size: "16x24" }, ...fields });

test("totals add up paid orders, and the CSV has one safe row per order", () => {
  const orders = [order({}), order({ refunded_cents: 4395, merchant_reference: "MMA-111111111111" }), order({ status: "pending_payment", paid_at: null })];
  assert.deepEqual(orderTotals(orders), { orders: 3, paid: 2, currency: "USD", mixedCurrencies: false, salesCents: 8262, taxCents: 528,
    refundedCents: 4395, discountCents: 0, quotedCostCents: 5062, marginCents: 8262 - 5062 - 4395 });
  const csv = ordersCsv([order({ customer: { name: "=HYPERLINK(\"x\")", email: "a,b@example.com" } })]).split("\r\n");
  assert.equal(csv[0].split(",")[0], "Order");
  assert.match(csv[1], /^MMA-0123456789AB,2026-12-03 17:32,2026-12-03 17:33,paid,shipped,"'=HYPERLINK\(""x""\)","a,b@example.com",poster,16x24,1,Standard,,0.00,41.31,2.64,43.95,0.00,25.31,16.00,USD,no$/);
});

test("Prodigi dashboard links use the order number and skip sandbox orders", async () => {
  const { prodigiDashboardUrl } = await import("../src/lib/prodigi-dashboard.ts");
  assert.equal(prodigiDashboardUrl("ord_14933815", false), "https://dashboard.prodigi.com/orders/14933815/detail");
  assert.equal(prodigiDashboardUrl("14933815", false), "https://dashboard.prodigi.com/orders/14933815/detail");
  assert.equal(prodigiDashboardUrl("ord_14933815", true), null);
  assert.equal(prodigiDashboardUrl(null, false), null);
  assert.equal(prodigiDashboardUrl("ord_../x", false), null);
});

test("the site address comes from PUBLIC_APP_URL, else the live domain", async () => {
  const { siteUrl, publicPages } = await import("../src/lib/site-url.ts");
  assert.equal(siteUrl({ PUBLIC_APP_URL: "https://preview.example.com/" }), "https://preview.example.com");
  assert.equal(siteUrl({}), "https://worldbuildermaps.com");
  assert.equal(siteUrl({ PUBLIC_APP_URL: "not a url" }), "https://worldbuildermaps.com");
  assert.ok(publicPages.every(page => !/^\/(admin|account|order|api)/.test(page.path)));
});

test("discount codes: codes, descriptions, expiry and the admin's form", async () => {
  const { normalizeCode, describeDiscount, parseNewCode, endOfEasternDay, unusableReason } = await import("../src/lib/discounts.ts");
  assert.equal(normalizeCode(" launch20 "), "LAUNCH20");
  assert.equal(normalizeCode("no"), null);
  assert.equal(normalizeCode("HAS SPACE"), null);
  assert.equal(describeDiscount({ percentOff: 20, amountOffCents: null, currency: null }), "20% off your prints");
  assert.equal(describeDiscount({ percentOff: null, amountOffCents: 500, currency: "usd" }), "$5.00 off your prints");
  // The last day runs to 23:59:59 in New York, in winter (EST) and summer (EDT).
  assert.equal(endOfEasternDay("2026-12-31").toISOString(), "2027-01-01T04:59:59.000Z");
  assert.equal(endOfEasternDay("2026-07-04").toISOString(), "2026-07-05T03:59:59.000Z");
  const now = Date.parse("2026-12-05T12:00:00Z");
  assert.deepEqual(parseNewCode({ code: "launch20", percentOff: "20", oneTime: true }, now), { code: "LAUNCH20", percentOff: 20, expiresAt: null, oneTime: true });
  assert.deepEqual(parseNewCode({ code: "FIVE", amountOff: "5", expiresOn: "2026-12-31" }, now),
    { code: "FIVE", amountOffCents: 500, expiresAt: new Date("2027-01-01T04:59:59.000Z"), oneTime: false });
  assert.ok("error" in parseNewCode({ code: "BOTH", percentOff: "10", amountOff: "5" }, now));
  assert.ok("error" in parseNewCode({ code: "NONE" }, now));
  assert.ok("error" in parseNewCode({ code: "BIG", percentOff: "150" }, now));
  assert.ok("error" in parseNewCode({ code: "OLD", percentOff: "10", expiresOn: "2026-12-04" }, now));
  // A code can't be used once expired, used up or switched off.
  const promotion = (change = {}) => ({ id: "promo_1", code: "X", active: true, created: 0, customer: null, expires_at: null, max_redemptions: null,
    times_redeemed: 0, restrictions: {}, promotion: { type: "coupon", coupon: { valid: true, percent_off: 10, amount_off: null, currency: null, applies_to: null } }, ...change });
  assert.equal(unusableReason(promotion(), "USD", now), null);
  assert.equal(unusableReason(promotion({ expires_at: now / 1000 - 1 }), "USD", now), "expired");
  assert.equal(unusableReason(promotion({ max_redemptions: 1, times_redeemed: 1 }), "USD", now), "used");
  assert.equal(unusableReason(promotion({ active: false }), "USD", now), "inactive");
});
