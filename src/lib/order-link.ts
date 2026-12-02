import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Order status links work on any device: the link carries a key derived from the order id and a server
// secret, so whoever has the link (from the confirmation email or the Stripe receipt redirect) can view
// that one order. The browser that placed the order can still view it without the key.

// A server-only key for one purpose (order links, sign-in codes, account sessions), derived from
// ORDER_LINK_SECRET or, failing that, the Supabase service-role key.
export function derivedSecret(purpose: string, env: Record<string, string | undefined> = process.env) {
  const base = env.ORDER_LINK_SECRET?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base) throw new Error("ORDER_LINK_SECRET or SUPABASE_SERVICE_ROLE_KEY is required.");
  return createHash("sha256").update(`map-maker-${purpose}:${base}`).digest();
}
const secret = (env: Record<string, string | undefined>) => derivedSecret("order-link", env);

export function orderKey(orderId: string, env: Record<string, string | undefined> = process.env) {
  return createHmac("sha256", secret(env)).update(`order:${orderId}`).digest("base64url").slice(0, 32);
}

export function validOrderKey(orderId: string, key: unknown, env: Record<string, string | undefined> = process.env) {
  if (typeof key !== "string" || key.length !== 32) return false;
  const expected = Buffer.from(orderKey(orderId, env));
  return timingSafeEqual(expected, Buffer.from(key));
}

// Without a secret configured the link still works, but only in the browser that placed the order.
export function orderUrl(appUrl: string, orderId: string, env: Record<string, string | undefined> = process.env) {
  const base = `${appUrl.replace(/\/$/, "")}/order/${orderId}`;
  try { return `${base}?key=${orderKey(orderId, env)}`; } catch { return base; }
}
