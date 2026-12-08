import assert from "node:assert/strict";
import test from "node:test";

const env = { ORDER_LINK_SECRET: "test-secret", INBOX_ADDRESS: "Worldbuilder Maps <orders@mail.example.com>" };

test("follow-up emails: sender, unsubscribe keys, content and the postal address", async () => {
  const { followUpEmail, marketingFrom, unsubscribeKey, validUnsubscribeKey } = await import("../src/lib/followups.ts");
  assert.equal(marketingFrom(env), "Worldbuilder Maps <hello@mail.example.com>");
  assert.equal(marketingFrom({ ...env, MARKETING_FROM: "Maps <news@mail.example.com>" }), "Maps <news@mail.example.com>");
  assert.equal(marketingFrom({}), null);
  const key = unsubscribeKey("Ada@Example.com", env);
  assert.ok(validUnsubscribeKey("ada@example.com", key, env));
  assert.ok(!validUnsubscribeKey("eve@example.com", key, env));
  assert.ok(!validUnsubscribeKey("ada@example.com", "x".repeat(32), env));

  const context = { appUrl: "https://maps.example", postalAddress: "PO Box 1\nHarrisburg, PA 17101" };
  const abandoned = followUpEmail({ kind: "abandoned_order", subject_id: "p1", email: "ada@example.com", title: "Reedwater", order_id: "o1" }, context, env);
  assert.equal(abandoned.subject, "Your map is ready to order");
  assert.match(abandoned.text, /^Your map “Reedwater” is saved, but it hasn't been ordered yet\./);
  assert.match(abandoned.text, /https:\/\/maps\.example\/create/);
  assert.match(abandoned.text, /PO Box 1\nHarrisburg, PA 17101/);
  assert.match(abandoned.text, /Unsubscribe: https:\/\/maps\.example\/unsubscribe\?email=ada%40example\.com&key=/);
  assert.match(abandoned.html, /PO Box 1<br>Harrisburg, PA 17101/);
  const unfinished = followUpEmail({ kind: "unfinished_map", subject_id: "p2", email: "ada@example.com", title: null, order_id: null }, context, env);
  assert.equal(unfinished.subject, "Your map is waiting in the studio");
  assert.match(unfinished.text, /^Your map is saved/);
  const review = followUpEmail({ kind: "review_request", subject_id: "o3", email: "ada@example.com", title: "<b>", order_id: "o3" }, context, env);
  assert.match(review.text, /https:\/\/maps\.example\/review\/o3\?key=/);
  assert.ok(!review.html.includes("<b>"));
});

test("follow-up settings and reviews are checked", async () => {
  const { parseSettings, parseReview } = await import("../src/lib/followups.ts");
  const base = { abandoned_order_enabled: true, abandoned_order_days: 3, unfinished_map_enabled: false, unfinished_map_days: 7,
    review_request_enabled: true, review_request_days: 14, postal_address: "  PO Box 1\r\nHarrisburg, PA 17101 " };
  assert.deepEqual(parseSettings(base), { ...base, postal_address: "PO Box 1\nHarrisburg, PA 17101" });
  assert.equal(parseSettings({ ...base, postal_address: "" }).postal_address, null);
  assert.ok("error" in parseSettings({ ...base, abandoned_order_days: 0 }));
  assert.ok("error" in parseSettings({ ...base, review_request_days: 2.5 }));
  assert.ok("error" in parseSettings({ ...base, postal_address: "short" }));
  assert.deepEqual(parseReview({ thumbsUp: true, name: " Ada ", comment: "" }), { thumbsUp: true, name: "Ada", comment: null });
  assert.ok("error" in parseReview({ name: "Ada" }));
  assert.ok("error" in parseReview({ thumbsUp: false, comment: "x".repeat(2001) }));
});
