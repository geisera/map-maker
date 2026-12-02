import { connection } from "next/server";
import { adminPassword, clientHash, failedLoginWindowMs, maxFailedLogins, passwordMatches, sameOrigin } from "@/lib/admin-auth";
import { adminFailure, endAdminSession, requireAdmin, startAdminSession } from "@/lib/admin-session";
import { recentFailedLogins, recordAdminLogin } from "@/lib/storage";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  await connection();
  try {
    await requireAdmin(request);
    return Response.json({ signedIn: true }, { headers: noStore });
  } catch (error) {
    return adminFailure(error);
  }
}

export async function POST(request: Request) {
  await connection();
  const password = adminPassword();
  if (!password) return Response.json({ error: "Admin is not configured: set ADMIN_PASSWORD (at least 12 characters)." }, { status: 503 });
  if (!sameOrigin(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  const body = await request.json().catch(() => null) as { password?: unknown } | null;
  try {
    const client = clientHash(request, password);
    if (await recentFailedLogins(client, new Date(Date.now() - failedLoginWindowMs)) >= maxFailedLogins)
      return Response.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
    const ok = passwordMatches(password, body?.password);
    await recordAdminLogin(client, ok);
    if (!ok) {
      console.warn("[admin] failed sign-in");
      return Response.json({ error: "That password is not correct." }, { status: 401 });
    }
    await startAdminSession(password);
    return Response.json({ signedIn: true }, { headers: noStore });
  } catch (error) {
    return adminFailure(error);
  }
}

export async function DELETE(request: Request) {
  await connection();
  if (!sameOrigin(request)) return Response.json({ error: "Request refused." }, { status: 403 });
  await endAdminSession();
  return new Response(null, { status: 204 });
}
