import { createHmac, timingSafeEqual } from "node:crypto";

// Verifies a Resend (Svix) webhook: HMAC-SHA256 of "id.timestamp.body" with the base64 key after
// "whsec_", sent as one or more "v1,<base64>" signatures. Signatures older than five minutes are refused.
export function verifyResendWebhook(body: string, headers: { id: string | null; timestamp: string | null; signature: string | null },
  secret: string | undefined, now = Date.now()) {
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false;
  const sent = Number(headers.timestamp) * 1000;
  if (!Number.isFinite(sent) || Math.abs(now - sent) > 5 * 60_000) return false;
  const key = Buffer.from(secret.trim().replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${headers.id}.${headers.timestamp}.${body}`).digest();
  return headers.signature.split(" ").some(part => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
