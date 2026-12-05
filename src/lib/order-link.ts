import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Order status links work on any device: the link carries a key derived from the order id and a server
// secret, so whoever has the link (from the confirmation email or the Stripe receipt redirect) can view
// that one order. The browser that placed the order can still view it without the key.

// Server-only keys, one per purpose (order links, sign-in codes, account and save cookies), derived from
// ORDER_LINK_SECRET or, until that is set, the Supabase service-role key. New links and cookies are
// signed with the first; links and cookies are accepted if they match any (see derivedSecrets).
const base = (value: string | undefined) => value?.trim() || null;
const derive = (purpose: string, secret: string) => createHash("sha256").update(`map-maker-${purpose}:${secret}`).digest();

export function derivedSecret(purpose: string, env: Record<string, string | undefined> = process.env) {
  const secret = base(env.ORDER_LINK_SECRET) ?? base(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!secret) throw new Error("ORDER_LINK_SECRET or SUPABASE_SERVICE_ROLE_KEY is required.");
  return derive(purpose, secret);
}

// Every key that still verifies: the current one, then the previous one, so that setting or changing
// ORDER_LINK_SECRET keeps links already emailed and customers already signed in working. The previous
// one is ORDER_LINK_SECRET_PREVIOUS if set (put the old ORDER_LINK_SECRET there when changing it), or
// else, while ORDER_LINK_SECRET is set, the one derived from the service-role key, which signed
// everything before ORDER_LINK_SECRET existed.
export function derivedSecrets(purpose: string, env: Record<string, string | undefined> = process.env) {
  const current = derivedSecret(purpose, env);
  const previous = base(env.ORDER_LINK_SECRET_PREVIOUS) ?? (base(env.ORDER_LINK_SECRET) ? base(env.SUPABASE_SERVICE_ROLE_KEY) : null);
  const keys = [current];
  if (previous) {
    const old = derive(purpose, previous);
    if (!old.equals(current)) keys.push(old);
  }
  return keys;
}
const secret = (env: Record<string, string | undefined>) => derivedSecret("order-link", env);

const keyWith = (secret: Buffer, orderId: string) => createHmac("sha256", secret).update(`order:${orderId}`).digest("base64url").slice(0, 32);

export function orderKey(orderId: string, env: Record<string, string | undefined> = process.env) {
  return keyWith(secret(env), orderId);
}

export function validOrderKey(orderId: string, key: unknown, env: Record<string, string | undefined> = process.env) {
  if (typeof key !== "string" || key.length !== 32) return false;
  const given = Buffer.from(key);
  return derivedSecrets("order-link", env).some(candidate => timingSafeEqual(Buffer.from(keyWith(candidate, orderId)), given));
}

// Without a secret configured the link still works, but only in the browser that placed the order.
export function orderUrl(appUrl: string, orderId: string, env: Record<string, string | undefined> = process.env) {
  const base = `${appUrl.replace(/\/$/, "")}/order/${orderId}`;
  try { return `${base}?key=${orderKey(orderId, env)}`; } catch { return base; }
}
