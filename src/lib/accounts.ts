import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { derivedSecret } from "./order-link.ts";

// Customer accounts in the pattern of Shopify's customer accounts: no sign-up and no password. A customer
// enters an email address, receives a six-digit code, and is signed in for 90 days with a signed cookie.

export const accountCookie = "mm_account";
export const accountSessionSeconds = 90 * 24 * 60 * 60;
export const codeLifetimeMinutes = 10;
export const maxCodesPerEmailPerHour = 5;
export const maxCodesPerClientPerHour = 10;
export const accountDraftRetentionDays = 365;

export function normalizeEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  // "*" is a wildcard in PostgREST filters, so it is not accepted in addresses.
  return email.length <= 254 && /^[^@\s*]+@[^@\s*]+\.[^@\s*]+$/.test(email) ? email : null;
}

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const validCodeFormat = (value: unknown): value is string => typeof value === "string" && /^\d{6}$/.test(value.trim());

export function codeHash(email: string, code: string, env: Record<string, string | undefined> = process.env) {
  return createHmac("sha256", derivedSecret("sign-in-code", env)).update(`${email}:${code.trim()}`).digest("hex");
}

export function clientKey(request: Request, env: Record<string, string | undefined> = process.env) {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return createHmac("sha256", derivedSecret("sign-in-client", env)).update(address).digest("hex");
}

const sign = (customerId: string, expires: number, env: Record<string, string | undefined>) =>
  createHmac("sha256", derivedSecret("account-session", env)).update(`${customerId}.${expires}`).digest("base64url");

export function accountToken(customerId: string, now = Date.now(), env: Record<string, string | undefined> = process.env) {
  const expires = Math.floor(now / 1000) + accountSessionSeconds;
  return `${customerId}.${expires}.${sign(customerId, expires, env)}`;
}

// Returns the customer id a valid, unexpired token names, or null.
export function readAccountToken(token: string | undefined, now = Date.now(), env: Record<string, string | undefined> = process.env) {
  const [customerId, expiresText, signature] = token?.split(".") ?? [];
  const expires = Number(expiresText);
  if (!customerId || !/^[0-9a-f-]{36}$/.test(customerId) || !Number.isInteger(expires) || expires * 1000 <= now || !signature) return null;
  const expected = Buffer.from(sign(customerId, expires, env));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? customerId : null;
}

export function signInEmail(code: string) {
  const subject = `Your Worldbuilder Maps sign-in code: ${code}`;
  const text = [
    `Your sign-in code is ${code}.`, "",
    `Enter it on the sign-in page to see your maps and orders. It expires in ${codeLifetimeMinutes} minutes and can be used once.`, "",
    "If you did not ask to sign in, you can ignore this email.",
  ].join("\n");
  const html = `<p>Your sign-in code is</p><p style="font-size:28px;font-weight:600;letter-spacing:6px">${code}</p>`
    + `<p>Enter it on the sign-in page to see your maps and orders. It expires in ${codeLifetimeMinutes} minutes and can be used once.</p>`
    + "<p>If you did not ask to sign in, you can ignore this email.</p>";
  return { subject, text, html };
}
