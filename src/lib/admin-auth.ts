import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Operator sign-in for /admin. One password (ADMIN_PASSWORD, at least 12 characters) unlocks a signed,
// httpOnly session cookie valid for 12 hours. Changing the password ends every session. Failed attempts
// are throttled per client address (see the admin session route).

export const adminCookie = "mm_admin";
export const adminSessionSeconds = 12 * 60 * 60;
export const maxFailedLogins = 10;
export const failedLoginWindowMs = 15 * 60 * 1000;

export function adminPassword(env: Record<string, string | undefined> = process.env) {
  const password = env.ADMIN_PASSWORD?.trim();
  return password && password.length >= 12 ? password : null;
}

const signingKey = (password: string) => createHash("sha256").update(`map-maker-admin:${password}`).digest();
const sign = (password: string, expires: number) => createHmac("sha256", signingKey(password)).update(`admin:${expires}`).digest("base64url");
const equal = (a: string, b: string) => {
  const left = createHash("sha256").update(a).digest(), right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right) && a === b;
};

export function passwordMatches(password: string, given: unknown) {
  return typeof given === "string" && equal(password, given);
}

export function adminToken(password: string, now = Date.now()) {
  const expires = Math.floor(now / 1000) + adminSessionSeconds;
  return `${expires}.${sign(password, expires)}`;
}

export function validAdminToken(password: string | null, token: string | undefined, now = Date.now()) {
  if (!password || !token) return false;
  const [expiresText, signature] = token.split(".");
  const expires = Number(expiresText);
  if (!Number.isInteger(expires) || expires * 1000 <= now || !signature) return false;
  return equal(sign(password, expires), signature);
}

// Hashes the client address with the password so stored attempts reveal neither.
export function clientHash(request: Request, password: string) {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return createHmac("sha256", signingKey(password)).update(`client:${address}`).digest("hex");
}

// State-changing admin requests must come from this site's own pages.
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !!origin && origin === new URL(request.url).origin;
}
