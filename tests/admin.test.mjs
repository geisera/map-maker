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
