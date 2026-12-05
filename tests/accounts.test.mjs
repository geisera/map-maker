import assert from "node:assert/strict";
import test from "node:test";
import { accountToken, codeHash, newCode, normalizeEmail, readAccountToken, signInEmail, validCodeFormat } from "../src/lib/accounts.ts";

const env = { SUPABASE_SERVICE_ROLE_KEY: "service-key" };
const id = "11111111-1111-4111-8111-111111111111";

test("emails are normalized, and addresses PostgREST would treat as patterns are refused", () => {
  assert.equal(normalizeEmail("  Ada@Example.COM "), "ada@example.com");
  for (const bad of ["", "ada", "ada@", "@example.com", "a b@example.com", "a*@example.com", 42, null, `${"a".repeat(250)}@example.com`])
    assert.equal(normalizeEmail(bad), null);
});

test("codes are six digits, and only a keyed hash of the email and code is stored", () => {
  for (let index = 0; index < 50; index++) assert.match(newCode(), /^\d{6}$/);
  assert.ok(validCodeFormat("012345"));
  assert.ok(!validCodeFormat("12345"));
  assert.ok(!validCodeFormat("12a456"));
  const hash = codeHash("ada@example.com", "123456", env);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.ok(!hash.includes("123456"));
  assert.equal(hash, codeHash("ada@example.com", " 123456 ", env));
  assert.notEqual(hash, codeHash("bob@example.com", "123456", env));
  assert.notEqual(hash, codeHash("ada@example.com", "123456", { SUPABASE_SERVICE_ROLE_KEY: "other" }));
  const email = signInEmail("482913");
  assert.equal(email.subject, "Your Worldbuilder Maps sign-in code: 482913");
  assert.match(email.text, /expires in 10 minutes/);
});

test("account sessions are signed, name the customer and expire after 90 days", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  const token = accountToken(id, now, env);
  assert.equal(readAccountToken(token, now, env), id);
  // A sign-in from before ORDER_LINK_SECRET was set still counts once it is.
  assert.equal(readAccountToken(token, now, { ...env, ORDER_LINK_SECRET: "dedicated" }), id);
  assert.equal(readAccountToken(token, now, { ...env, ORDER_LINK_SECRET: "dedicated", ORDER_LINK_SECRET_PREVIOUS: "elsewhere" }), null);
  assert.equal(readAccountToken(token, now + 89 * 86400_000, env), id);
  assert.equal(readAccountToken(token, now + 90 * 86400_000, env), null);
  assert.equal(readAccountToken(token, now, { SUPABASE_SERVICE_ROLE_KEY: "other" }), null);
  const [, expires, signature] = token.split(".");
  assert.equal(readAccountToken(`22222222-2222-4222-8222-222222222222.${expires}.${signature}`, now, env), null);
  assert.equal(readAccountToken(undefined, now, env), null);
  assert.equal(readAccountToken("not-a-token", now, env), null);
});
