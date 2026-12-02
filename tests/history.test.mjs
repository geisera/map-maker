import assert from "node:assert/strict";
import test from "node:test";
import { describeEmail, describeEvent, history } from "../src/components/admin/history.ts";

const event = (kind, detail, at = "2026-12-02T19:00:00Z", id = 1) => describeEvent({ id, kind, detail, created_at: at });

test("order events read as plain sentences, with amounts in dollars", () => {
  assert.deepEqual(event("on_hold", { reason: "Prodigi's price rose by more than the allowed tolerance since the customer's quote",
    quotedItemsCents: 2172, currentItemsCents: 2174, quotedShippingCents: 1298, currentShippingCents: 1299 }), {
    key: "event-1", at: "2026-12-02T19:00:00Z", title: "Put on hold", tone: "warn", facts: [],
    lines: ["Prodigi's price rose by more than the allowed tolerance since the customer's quote", "Prints $21.72 → $21.74, shipping $12.98 → $12.99."],
  });
  assert.deepEqual(event("print_file", { key: "b9.jpg", bytes: 4734583, md5: "feb2", width: 4800, height: 7200 }).lines, ["4800 × 7200 px at 300 dpi, 4.7 MB."]);
  assert.deepEqual(event("submitted", { prodigiOrderId: "ord_1213765", outcome: "Created", issues: [] }).lines, ["Prodigi order ord_1213765."]);
  assert.equal(event("status", { status: "shipped", shipments: 1, issues: [] }).title, "Prodigi: shipped");
  assert.deepEqual(event("status", { status: "in_production", shipments: 0, issues: ["items.assets.failedToDownload: Retry"] }).lines,
    ["Issues: items.assets.failedToDownload: Retry"]);
  assert.deepEqual(event("refund", { by: "admin", refundId: "re_1", amountCents: 3479, status: "succeeded" }).lines, ["$34.79 refunded through Stripe by admin (succeeded)."]);
  assert.deepEqual(event("released", { by: "admin", acceptPriceRise: true }).lines, ["Sent on at Prodigi's current price by admin."]);
  assert.deepEqual(event("released", { reason: "cost drift within tolerance after PR #30" }).lines, ["Put back in the queue.", "cost drift within tolerance after PR #30"]);
  assert.equal(event("prodigi_cancel", { cancelled: false, outcome: "FailedToCancel" }).title, "Prodigi refused to cancel");
  assert.deepEqual(event("dispute", { reason: "product_not_received" }).lines, ["Reason: product not received.", "Respond in the Stripe dashboard."]);
  // Payment detail that only matters to a developer is not shown.
  assert.deepEqual(event("paid", { stripe_session: "cs_test_abc" }).facts, []);
});

test("unknown events and unexplained details are shown as labelled values, not JSON", () => {
  const unknown = event("manual_note", { noteText: "Called the customer", amountCents: 500, nested: { a: 1 } });
  assert.equal(unknown.title, "Manual note");
  assert.deepEqual(unknown.facts, [["Note Text", "Called the customer"], ["Amount Cents", "$5.00"], ["Nested", '{"a":1}']]);
  assert.deepEqual(event("submitted", { prodigiOrderId: "ord_1", outcome: "Created", issues: [], extra: "x" }).facts, [["Extra", "x"]]);
});

test("emails join the history, newest first", () => {
  assert.deepEqual(describeEmail({ kind: "confirmed", status: "failed", created_at: "2026-12-02T19:14:09Z" }),
    { key: "email-confirmed", at: "2026-12-02T19:14:09Z", title: "Order confirmation email", lines: ["Not sent: the email service refused it."], tone: "error", facts: [] });
  const entries = history([
    { id: 1, kind: "paid", detail: {}, created_at: "2026-12-02T15:39:39Z" },
    { id: 2, kind: "status", detail: { status: "shipped", shipments: 1, issues: [] }, created_at: "2026-12-02T19:47:06Z" },
  ], [{ kind: "shipped", status: "sent", created_at: "2026-12-02T19:47:07Z" }]);
  assert.deepEqual(entries.map(entry => entry.title), ["Shipped notice email", "Prodigi: shipped", "Payment received"]);
});
