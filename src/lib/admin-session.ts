import { cookies } from "next/headers";
import { adminCookie, adminPassword, adminSessionSeconds, adminToken, sameOrigin, validAdminToken } from "./admin-auth";

export class AdminDenied extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

// Route Handlers only. Throws AdminDenied when the request is not from a signed-in operator on this site.
export async function requireAdmin(request: Request, { mutation = false } = {}) {
  const password = adminPassword();
  if (!password) throw new AdminDenied("Admin is not configured: set ADMIN_PASSWORD (at least 12 characters).", 503);
  if (mutation && !sameOrigin(request)) throw new AdminDenied("Request refused.", 403);
  const token = (await cookies()).get(adminCookie)?.value;
  if (!validAdminToken(password, token)) throw new AdminDenied("Sign in to continue.", 401);
  return "admin";
}

export async function startAdminSession(password: string) {
  (await cookies()).set(adminCookie, adminToken(password), {
    httpOnly: true, sameSite: "strict", path: "/", maxAge: adminSessionSeconds, secure: process.env.NODE_ENV === "production",
  });
}

export async function endAdminSession() {
  (await cookies()).delete(adminCookie);
}

export function adminFailure(error: unknown) {
  if (error instanceof AdminDenied) return Response.json({ error: error.message }, { status: error.status });
  console.error("[admin] request failed", error instanceof Error ? error.message : error);
  return Response.json({ error: error instanceof Error ? error.message : "The request failed." }, { status: 502 });
}
