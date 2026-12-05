import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { derivedSecret, derivedSecrets } from "./order-link.ts";
import { maxActiveMaps } from "../config/limits.ts";

export { maxActiveMaps };

// Customer accounts in the pattern of Shopify's customer accounts: no sign-up and no password. A customer
// enters an email address, receives a six-digit code, and is signed in for 90 days with a signed cookie.

export const accountCookie = "mm_account";
export const accountSessionSeconds = 90 * 24 * 60 * 60;
export const codeLifetimeMinutes = 10;
export const maxCodesPerEmailPerHour = 5;
export const maxCodesPerClientPerHour = 10;
export const accountDraftRetentionDays = 365;
export const mapLimitMessage = (email: string) =>
  `You already have ${maxActiveMaps} maps saved to ${email}, the most you can keep at once. Delete one on Your maps to start another. Maps you've ordered a print of don't count.`;
// A map saved by email from the studio, without a code: this browser's maps (now and later) are saved to
// the account named by this cookie, but the browser is not signed in to it (that still needs the code).
export const saverCookie = "mm_saver";
export const saverSeconds = 365 * 24 * 60 * 60;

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

const signWith = (secret: Buffer, customerId: string, expires: number) =>
  createHmac("sha256", secret).update(`${customerId}.${expires}`).digest("base64url");
const sign = (customerId: string, expires: number, env: Record<string, string | undefined>, purpose = "account-session") =>
  signWith(derivedSecret(purpose, env), customerId, expires);
// Whether a signature matches under the current key or the previous one (see derivedSecrets).
const signedBy = (signature: string, customerId: string, expires: number, env: Record<string, string | undefined>, purpose: string) => {
  const given = Buffer.from(signature);
  return derivedSecrets(purpose, env).some(secret => {
    const expected = Buffer.from(signWith(secret, customerId, expires));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
};

export function saverToken(customerId: string, now = Date.now(), env: Record<string, string | undefined> = process.env) {
  const expires = Math.floor(now / 1000) + saverSeconds;
  return `${customerId}.${expires}.${sign(customerId, expires, env, "map-saver")}`;
}

export function readSaverToken(token: string | undefined, now = Date.now(), env: Record<string, string | undefined> = process.env) {
  const [customerId, expiresText, signature] = token?.split(".") ?? [];
  const expires = Number(expiresText);
  if (!customerId || !/^[0-9a-f-]{36}$/.test(customerId) || !Number.isInteger(expires) || expires * 1000 <= now || !signature) return null;
  return signedBy(signature, customerId, expires, env, "map-saver") ? customerId : null;
}

export function accountToken(customerId: string, now = Date.now(), env: Record<string, string | undefined> = process.env) {
  const expires = Math.floor(now / 1000) + accountSessionSeconds;
  return `${customerId}.${expires}.${sign(customerId, expires, env)}`;
}

// Returns the customer id a valid, unexpired token names, or null.
export function readAccountToken(token: string | undefined, now = Date.now(), env: Record<string, string | undefined> = process.env) {
  const [customerId, expiresText, signature] = token?.split(".") ?? [];
  const expires = Number(expiresText);
  if (!customerId || !/^[0-9a-f-]{36}$/.test(customerId) || !Number.isInteger(expires) || expires * 1000 <= now || !signature) return null;
  return signedBy(signature, customerId, expires, env, "account-session") ? customerId : null;
}

// A link that signs in with an emailed code: the page asks for one press before it uses the code, so a mail
// scanner that opens links cannot use it up.
export function signInLink(appUrl: string, email: string, code: string, next = "/account") {
  return `${appUrl}/account/sign-in?${new URLSearchParams({ email, code, next })}`;
}

const button = (href: string, label: string) => `<p><a href="${href}" style="display:inline-block;padding:12px 20px;border-radius:6px;`
  + `background:#2f5d50;color:#ffffff;font-weight:600;text-decoration:none">${label}</a></p>`;
const codeBlock = (code: string) => `<p style="font-size:28px;font-weight:600;letter-spacing:6px">${code}</p>`;

// Sent when a map is saved by email from the studio: the map is saved, and this signs them in to it.
export function mapSavedEmail(code: string, email: string, appUrl: string | undefined) {
  const link = appUrl ? signInLink(appUrl, email, code) : null;
  const subject = "Sign in to keep your map: Worldbuilder Maps";
  const text = [
    "Your map is saved to this email address. We have made you a free account; there is no password.", "",
    ...(link ? ["Sign in to finish and keep working on your map:", link, ""] : []),
    `Or enter this code in the studio: ${code}. It expires in ${codeLifetimeMinutes} minutes and can be used once.`, "",
    "Later, to open your maps on any device, sign in on the Your maps page with this email address.", "",
    "If you did not save a map, you can ignore this email.",
  ].join("\n");
  const html = "<p>Your map is saved to this email address. We have made you a free account; there is no password.</p>"
    + (link ? button(link, "Sign in and keep working") : "")
    + `<p>Or enter this code in the studio:</p>${codeBlock(code)}`
    + `<p>It expires in ${codeLifetimeMinutes} minutes and can be used once. Later, to open your maps on any device, sign in on the Your maps page with this email address.</p>`
    + "<p>If you did not save a map, you can ignore this email.</p>";
  return { subject, text, html };
}

export function signInEmail(code: string, email?: string, appUrl?: string) {
  const link = appUrl && email ? signInLink(appUrl, email, code) : null;
  const subject = `Your Worldbuilder Maps sign-in code: ${code}`;
  const text = [
    `Your sign-in code is ${code}.`, "",
    `Enter it on the sign-in page to see your maps and orders. It expires in ${codeLifetimeMinutes} minutes and can be used once.`, "",
    ...(link ? ["Or sign in with this link:", link, ""] : []),
    "If you did not ask to sign in, you can ignore this email.",
  ].join("\n");
  const html = `<p>Your sign-in code is</p>${codeBlock(code)}`
    + `<p>Enter it on the sign-in page to see your maps and orders. It expires in ${codeLifetimeMinutes} minutes and can be used once.</p>`
    + (link ? button(link, "Sign in") : "")
    + "<p>If you did not ask to sign in, you can ignore this email.</p>";
  return { subject, text, html };
}
