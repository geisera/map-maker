import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";

// Anonymous draft ownership. The browser holds a random token in an httpOnly cookie;
// the database stores only its SHA-256 hash.
const cookieName = "mm_draft";
const maxAge = 60 * 60 * 24 * 30;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

type CookieStore = Awaited<ReturnType<typeof cookies>>;

// Each request renews the expiry, so a draft stays reachable for 30 days after the last visit.
function store(cookieStore: CookieStore, token: string) {
  cookieStore.set(cookieName, token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge,
    secure: process.env.NODE_ENV === "production",
  });
  return hashSessionToken(token);
}

// Route Handlers only: reading also renews the cookie.
export async function readSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName)?.value;
  return token && tokenPattern.test(token) ? store(cookieStore, token) : null;
}

export async function ensureSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName)?.value;
  return store(cookieStore, token && tokenPattern.test(token) ? token : randomBytes(32).toString("base64url"));
}
